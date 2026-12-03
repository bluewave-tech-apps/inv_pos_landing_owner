import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'

const require = createRequire(import.meta.url)
const prismaPkgPath = require.resolve('prisma/package.json')
const prismaPkg = JSON.parse(fs.readFileSync(prismaPkgPath, 'utf8'))
const prismaEntry = path.resolve(path.dirname(prismaPkgPath), prismaPkg.bin.prisma)
const schemaPath = path.resolve(process.cwd(), 'prisma/schema.prisma')

function runPrisma(args) {
  execFileSync(process.execPath, [prismaEntry, ...args], {
    stdio: 'inherit',
  })
}

function parseSchemas(schemaText) {
  const datasourceMatch = schemaText.match(/datasource\s+\w+\s*\{[\s\S]*?\}/)
  const schemasMatch = datasourceMatch?.[0].match(/schemas\s*=\s*\[([^\]]*)\]/)
  if (!schemasMatch) {
    throw new Error('Could not find datasource `schemas = [...]` in prisma/schema.prisma')
  }

  const schemas = Array.from(schemasMatch[1].matchAll(/"([^"]+)"/g), (m) => m[1]).filter(
    (schema) => schema !== 'auth',
  )
  if (schemas.length === 0) {
    throw new Error('No non-auth schemas configured in datasource `schemas = [...]`')
  }

  return schemas
}

function formatSchemasLine(schemas) {
  return `schemas  = [${schemas.map((s) => JSON.stringify(s)).join(', ')}]`
}

function parseTopLevelEntries(schemaText) {
  const lines = schemaText.split(/\r?\n/)
  const entries = []
  let i = 0

  while (i < lines.length) {
    const commentStart = i
    while (i < lines.length && lines[i].startsWith('///')) {
      i += 1
    }

    const headerMatch =
      i < lines.length ? lines[i].match(/^(model|view|enum)\s+(\w+)\s*\{/) : null
    if (headerMatch) {
      const blockStart = i
      while (i < lines.length && lines[i] !== '}') {
        i += 1
      }
      if (i < lines.length && lines[i] === '}') {
        i += 1
      }
      entries.push({
        type: 'block',
        kind: headerMatch[1],
        name: headerMatch[2],
        commentLines: lines.slice(commentStart, blockStart),
        blockLines: lines.slice(blockStart, i),
      })
      continue
    }

    if (commentStart < i) {
      entries.push({ type: 'lines', lines: lines.slice(commentStart, i) })
      continue
    }

    entries.push({ type: 'lines', lines: [lines[i]] })
    i += 1
  }

  return entries
}

function isSubset(subSet, supSet) {
  for (const item of subSet) {
    if (!supSet.has(item)) return false
  }
  return true
}

function parseColumnsList(colsText) {
  return colsText
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
}

function fixPartialUniqueRelations(entries) {
  const modelMap = new Map()
  for (const entry of entries) {
    if (entry.type === 'block' && entry.kind === 'model') {
      modelMap.set(entry.name, entry)
    }
  }

  const fixes = []

  for (const [sourceName, entry] of modelMap) {
    const fullUniqueSets = []
    const partialUniqueSets = []

    for (const line of entry.blockLines) {
      const fieldMatch = line.match(/^\s+(\w+)\s+\S+/)
      if (fieldMatch && !line.trimStart().startsWith('@@')) {
        const fieldName = fieldMatch[1]
        if (/\s@id\b/.test(line)) {
          fullUniqueSets.push(new Set([fieldName]))
        }
        if (/\s@unique\b/.test(line)) {
          if (line.includes('where:')) {
            partialUniqueSets.push(new Set([fieldName]))
          } else {
            fullUniqueSets.push(new Set([fieldName]))
          }
        }
        continue
      }

      const blockIdMatch = line.match(/^\s+@@id\(\[([^\]]+)\]/)
      if (blockIdMatch) {
        fullUniqueSets.push(new Set(parseColumnsList(blockIdMatch[1])))
        continue
      }

      const blockUniqueMatch = line.match(/^\s+@@unique\(\[([^\]]+)\]/)
      if (blockUniqueMatch) {
        const colSet = new Set(parseColumnsList(blockUniqueMatch[1]))
        if (line.includes('where:')) {
          partialUniqueSets.push(colSet)
        } else {
          fullUniqueSets.push(colSet)
        }
      }
    }

    if (partialUniqueSets.length === 0) continue

    for (const line of entry.blockLines) {
      const relMatch = line.match(/^\s+\w+\s+(\w+)\??\s+@relation\((.*)\)\s*$/)
      if (!relMatch) continue

      const [, targetModel, args] = relMatch
      const fieldsMatch = args.match(/fields:\s*\[([^\]]+)\]/)
      if (!fieldsMatch) continue

      const fkColSet = new Set(parseColumnsList(fieldsMatch[1]))
      if (fullUniqueSets.some((uSet) => isSubset(uSet, fkColSet))) continue
      if (!partialUniqueSets.some((pSet) => isSubset(pSet, fkColSet))) continue

      const relNameMatch =
        args.match(/^\s*"([^"]+)"/) ?? args.match(/\bname:\s*"([^"]+)"/)
      fixes.push({
        targetModel,
        sourceName,
        relName: relNameMatch?.[1] ?? null,
      })
    }
  }

  for (const { targetModel, sourceName, relName } of fixes) {
    const targetEntry = modelMap.get(targetModel)
    if (!targetEntry) continue

    targetEntry.blockLines = targetEntry.blockLines.map((line) => {
      if (line.includes('fields:')) return line
      const m = line.match(/^(\s+\w+\s+)(\w+)\?(\s*(?:@relation\(.*\))?\s*)$/)
      if (!m || m[2] !== sourceName) return line

      if (relName) {
        if (!line.includes(`"${relName}"`)) return line
      } else if (line.includes('@relation("') || /\bname:\s*"/.test(line)) {
        return line
      }

      return `${m[1]}${sourceName}[]${m[3]}`
    })
  }
}

function stripAuthSchema(schemaText, targetSchemas) {
  const entries = parseTopLevelEntries(schemaText)
  const authTypeNames = new Set()

  for (const entry of entries) {
    if (entry.type !== 'block') continue
    if (entry.blockLines.some((line) => line.includes('@@schema("auth")'))) {
      authTypeNames.add(entry.name)
    }
  }

  const keptEntries = []
  for (const entry of entries) {
    if (entry.type !== 'block') {
      keptEntries.push(entry)
      continue
    }

    if (authTypeNames.has(entry.name) && entry.blockLines.some((l) => l.includes('@@schema("auth")'))) {
      continue
    }

    keptEntries.push({
      ...entry,
      blockLines: entry.blockLines.filter((line) => {
        const fieldMatch = line.match(/^\s+\w+\s+(\w+)(?:\?|\[\])?(?:\s|$)/)
        return !(fieldMatch && authTypeNames.has(fieldMatch[1]))
      }),
    })
  }

  fixPartialUniqueRelations(keptEntries)

  const out = []
  for (const entry of keptEntries) {
    if (entry.type !== 'block') {
      out.push(...entry.lines)
    } else {
      out.push(...entry.commentLines, ...entry.blockLines)
    }
  }

  return (
    out
      .join('\n')
      .replace(/schemas\s*=\s*\[[^\]]*\]/, formatSchemasLine(targetSchemas))
      .replace(/\n{3,}/g, '\n\n')
      .trimEnd() + '\n'
  )
}

const originalSchema = fs.readFileSync(schemaPath, 'utf8')
const targetSchemas = parseSchemas(originalSchema)
const pullSchemas = Array.from(new Set(['auth', ...targetSchemas]))

try {
  // Temporarily include `auth` during `db pull` so Prisma resolves cross-schema
  // FKs pointing to `auth.users(id)` without P4002.
  const pullSchema = originalSchema.replace(
    /schemas\s*=\s*\[[^\]]*\]/,
    formatSchemasLine(pullSchemas),
  )
  fs.writeFileSync(schemaPath, pullSchema, 'utf8')

  runPrisma(['db', 'pull'])

  const pulled = fs.readFileSync(schemaPath, 'utf8')
  fs.writeFileSync(schemaPath, stripAuthSchema(pulled, targetSchemas), 'utf8')

  runPrisma(['format'])
  runPrisma(['validate'])
} catch (error) {
  fs.writeFileSync(schemaPath, originalSchema, 'utf8')
  throw error
}

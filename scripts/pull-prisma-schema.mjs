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

function stripAuthSchema(schemaText) {
  const lines = schemaText.split(/\r?\n/)
  const out = []
  let i = 0

  while (i < lines.length) {
    const commentStart = i
    while (i < lines.length && lines[i].startsWith('///')) {
      i += 1
    }

    if (i < lines.length && /^(model|view|enum)\s+\w+\s*\{/.test(lines[i])) {
      const blockStart = i
      while (i < lines.length && lines[i] !== '}') {
        i += 1
      }
      if (i < lines.length && lines[i] === '}') {
        i += 1
      }
      const blockText = lines.slice(blockStart, i).join('\n')
      if (!blockText.includes('@@schema("auth")')) {
        out.push(...lines.slice(commentStart, i))
      }
      continue
    }

    if (commentStart < i) {
      out.push(...lines.slice(commentStart, i))
      continue
    }

    out.push(lines[i])
    i += 1
  }

  return (
    out
      .join('\n')
      .replace(/schemas\s*=\s*\[[^\]]*\]/, 'schemas  = ["bluewave_core"]')
      .replace(
        /^\s*users\s+users\s+@relation\(fields:\s*\[auth_user_id\],\s*references:\s*\[id\][^\n]*\)\r?\n/gm,
        '',
      )
      .replace(/\n{3,}/g, '\n\n')
      .trimEnd() + '\n'
  )
}

const originalSchema = fs.readFileSync(schemaPath, 'utf8')

try {
  // Temporarily include `auth` during `db pull` so Prisma resolves the cross-schema
  // FK from bluewave_core.platform_users(auth_user_id) -> auth.users(id) without P4002.
  const pullSchema = originalSchema.replace(
    /schemas\s*=\s*\[[^\]]*\]/,
    'schemas  = ["auth", "bluewave_core"]',
  )
  fs.writeFileSync(schemaPath, pullSchema, 'utf8')

  runPrisma(['db', 'pull'])

  const pulled = fs.readFileSync(schemaPath, 'utf8')
  fs.writeFileSync(schemaPath, stripAuthSchema(pulled), 'utf8')

  runPrisma(['format'])
  runPrisma(['validate'])
} catch (error) {
  fs.writeFileSync(schemaPath, originalSchema, 'utf8')
  throw error
}

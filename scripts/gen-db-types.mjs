import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

const directUrl = process.env.DIRECT_URL
if (!directUrl) {
  console.error('Error: DIRECT_URL is not set in environment / .env')
  process.exit(1)
}

const outPath = path.resolve(process.cwd(), 'src/types/database.types.ts')
fs.mkdirSync(path.dirname(outPath), { recursive: true })

const cliBin = path.resolve(
  process.cwd(),
  process.platform === 'win32' ? 'node_modules/.bin/supabase.cmd' : 'node_modules/.bin/supabase',
)

const stdout = execFileSync(
  cliBin,
  ['gen', 'types', 'typescript', '--db-url', directUrl, '--schema', 'bluewave_core'],
  {
    encoding: 'utf8',
    shell: process.platform === 'win32',
    stdio: ['ignore', 'pipe', 'pipe'],
  },
)

if (!stdout.includes('bluewave_core')) {
  console.error('Generated types did not include bluewave_core schema.')
  process.exit(1)
}

fs.writeFileSync(outPath, stdout, 'utf8')
console.log(`Generated ${outPath} cleanly (${stdout.length} bytes).`)

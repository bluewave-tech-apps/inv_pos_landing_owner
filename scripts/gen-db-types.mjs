import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'

const directUrl = process.env.DIRECT_URL
if (!directUrl) {
  console.error('Error: DIRECT_URL is not set in environment / .env')
  process.exit(1)
}

const outPath = path.resolve(process.cwd(), 'src/types/database.types.ts')
fs.mkdirSync(path.dirname(outPath), { recursive: true })

const require = createRequire(import.meta.url)
const supabasePkgPath = require.resolve('supabase/package.json')
const supabaseEntry = path.resolve(path.dirname(supabasePkgPath), 'dist/supabase.js')

const stdout = execFileSync(
  process.execPath,
  [supabaseEntry, 'gen', 'types', 'typescript', '--db-url', directUrl, '--schema', 'bluewave_core'],
  {
    encoding: 'utf8',
    shell: false,
    stdio: ['ignore', 'pipe', 'pipe'],
  },
)

if (!stdout.includes('bluewave_core')) {
  console.error('Generated types did not include bluewave_core schema.')
  process.exit(1)
}

fs.writeFileSync(outPath, stdout, 'utf8')
console.log(`Generated ${outPath} cleanly (${stdout.length} bytes).`)

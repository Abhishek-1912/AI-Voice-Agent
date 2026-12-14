// Puts a business on a plan. There is no payment yet, so only whoever runs the servers can do this.
//   pnpm plan:set <business number> free|growth|professional|enterprise
import pg from 'pg'
import { readFileSync } from 'node:fs'

const [id, plan] = process.argv.slice(2)
if (!Number.isInteger(Number(id)) || !plan) throw new Error('usage: pnpm plan:set <business number> <plan>')
const url = process.env.DATABASE_URL || (process.env.DATABASE_URL_FILE && readFileSync(process.env.DATABASE_URL_FILE, 'utf8').trim())
if (!url) throw new Error('DATABASE_URL is not set')
const db = new pg.Client({ connectionString: url })
await db.connect()
const { rowCount } = await db.query('update workspaces set plan = $2 where id = $1', [Number(id), plan])
await db.end()
if (!rowCount) throw new Error('No business has that number')
console.log(`business ${id} is now on the ${plan} plan`)

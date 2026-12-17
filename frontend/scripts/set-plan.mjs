// Puts a business on a plan. There is no payment yet, so only whoever runs the servers can do this.
//   pnpm plan:set <business number> free|growth|professional|enterprise
import pg from 'pg'
import { connectionConfig } from '../db/connection.mjs'

const [id, plan] = process.argv.slice(2)
if (!Number.isInteger(Number(id)) || !plan) throw new Error('usage: pnpm plan:set <business number> <plan>')
const db = new pg.Client(connectionConfig())
await db.connect()
const { rowCount } = await db.query('update workspaces set plan = $2 where id = $1', [Number(id), plan])
await db.end()
if (!rowCount) throw new Error('No business has that number')
console.log(`business ${id} is now on the ${plan} plan`)

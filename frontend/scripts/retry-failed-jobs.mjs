// Puts failed background jobs back in the queue. Run: pnpm jobs:retry
import pg from 'pg'
import { readFileSync } from 'node:fs'

const url = process.env.DATABASE_URL || (process.env.DATABASE_URL_FILE && readFileSync(process.env.DATABASE_URL_FILE, 'utf8').trim())
if (!url) throw new Error('DATABASE_URL is not set')
const db = new pg.Client({ connectionString: url })
await db.connect()
await db.query('begin')
await db.query(`update calls set processing = 'pending' where id in (select call_id from jobs where status = 'failed' and kind = 'post_call')`)
const { rowCount } = await db.query(
  `update jobs set status = 'queued', attempts = 0, run_after = now(), last_error = '', finished_at = null where status = 'failed'`,
)
await db.query('commit')
await db.end()
console.log(`${rowCount} job(s) queued again`)

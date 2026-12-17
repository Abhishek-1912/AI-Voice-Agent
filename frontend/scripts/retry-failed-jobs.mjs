// Puts failed background jobs back in the queue. Run: pnpm jobs:retry
import pg from 'pg'
import { connectionConfig } from '../db/connection.mjs'

const db = new pg.Client(connectionConfig())
await db.connect()
await db.query('begin')
await db.query(`update calls set processing = 'pending' where id in (select call_id from jobs where status = 'failed' and kind = 'post_call')`)
const { rowCount } = await db.query(
  `update jobs set status = 'queued', attempts = 0, run_after = now(), last_error = '', finished_at = null where status = 'failed'`,
)
await db.query('commit')
await db.end()
console.log(`${rowCount} job(s) queued again`)

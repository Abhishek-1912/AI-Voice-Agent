// Database migrations. Each file in db/migrations runs once, in name order, inside its own transaction.
//   node db/migrate.mjs up [--to NAME]        apply what is pending
//   node db/migrate.mjs status                show applied, pending and edited files
//   node db/migrate.mjs down [--steps N] --yes   undo the newest N using their .down.sql files
import { createHash } from 'node:crypto'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import pg from 'pg'

const folder = new URL('./migrations/', import.meta.url)
const files = readdirSync(folder).filter((f) => f.endsWith('.sql') && !f.endsWith('.down.sql')).sort()
const read = (name) => readFileSync(new URL(name, folder), 'utf8')
const checksum = (name) => createHash('sha256').update(read(name)).digest('hex')
const downFile = (name) => name.replace(/\.sql$/, '.down.sql')

const [command = 'up', ...args] = process.argv.slice(2)
const option = (flag) => (args.includes(flag) ? args[args.indexOf(flag) + 1] : undefined)

// DATABASE_URL_FILE lets the address, with its password, come from a mounted secret.
const connectionString = process.env.DATABASE_URL_FILE ? readFileSync(process.env.DATABASE_URL_FILE, 'utf8').trim() : process.env.DATABASE_URL
if (!connectionString) throw new Error('DATABASE_URL is not set')

const client = new pg.Client({ connectionString })
await client.connect()

async function transaction(work) {
  await client.query('begin')
  try {
    await work()
    await client.query('commit')
  } catch (error) {
    await client.query('rollback')
    throw error
  }
}

async function applied() {
  return (await client.query('select name, checksum from schema_migrations order by name')).rows
}

try {
  // One migration run at a time, however many copies of the app start together.
  await client.query("select pg_advisory_lock(hashtext('schema_migrations'))")
  await client.query('create table if not exists schema_migrations (name text primary key, applied_at timestamptz not null default now())')
  await client.query('alter table schema_migrations add column if not exists checksum text')
  const done = new Map((await applied()).map((m) => [m.name, m.checksum]))

  if (command === 'up') {
    const to = option('--to')
    if (to && !files.includes(to)) throw new Error(`No migration called ${to}`)
    for (const name of files) {
      if (!done.has(name)) {
        await transaction(async () => {
          await client.query(read(name))
          await client.query('insert into schema_migrations (name, checksum) values ($1, $2)', [name, checksum(name)])
        })
        console.log(`Applied ${name}`)
      } else if (done.get(name) === null) {
        await client.query('update schema_migrations set checksum = $2 where name = $1', [name, checksum(name)])
      }
      if (name === to) break
    }
    console.log('Database is ready')
  } else if (command === 'status') {
    for (const name of files) {
      const state = !done.has(name) ? 'pending' : done.get(name) && done.get(name) !== checksum(name) ? 'CHANGED' : 'applied'
      console.log(`${state.padEnd(8)}${name}`)
    }
    for (const name of done.keys()) if (!files.includes(name)) console.log(`MISSING ${name}`)
  } else if (command === 'down') {
    if (!args.includes('--yes')) throw new Error('Rolling back removes columns and tables, with their data. Back up first, then add --yes.')
    const steps = Number(option('--steps') ?? 1)
    if (!Number.isInteger(steps) || steps < 1) throw new Error('--steps must be a positive number')
    const newest = [...done.keys()].sort().reverse().slice(0, steps)
    const stuck = newest.find((name) => !existsSync(new URL(downFile(name), folder)))
    if (stuck) throw new Error(`${stuck} cannot be rolled back; restore a backup instead`)
    for (const name of newest) {
      await transaction(async () => {
        await client.query(read(downFile(name)))
        await client.query('delete from schema_migrations where name = $1', [name])
      })
      console.log(`Rolled back ${name}`)
    }
  } else {
    throw new Error('Use: up, status or down')
  }
} finally {
  await client.end()
}

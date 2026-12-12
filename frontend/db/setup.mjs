// Creates the database tables. Safe to run again. Use: pnpm db:setup
import { readFile } from 'node:fs/promises'
import { getMigrations } from 'better-auth/db/migration'
import pg from 'pg'
import { authOptions } from '../lib/auth-options.ts'

const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL })
const { runMigrations } = await getMigrations({ ...authOptions, database: pool })
await runMigrations()
await pool.query(await readFile(new URL('./schema.sql', import.meta.url), 'utf8'))
await pool.end()
console.log('Database is ready')

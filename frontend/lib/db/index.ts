import { drizzle } from 'drizzle-orm/node-postgres'
import { Pool } from 'pg'
import { connectionConfig } from '../../db/connection.mjs'
import * as schema from './schema'

const globalForDb = globalThis as unknown as { pool?: Pool }

export const pool = globalForDb.pool ?? new Pool(connectionConfig(process.env, { required: false }))
if (process.env.NODE_ENV !== 'production') globalForDb.pool = pool

export const db = drizzle(pool, { schema })

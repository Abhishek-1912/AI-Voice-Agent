import 'server-only'
import { betterAuth } from 'better-auth'
import { pool } from '@/lib/db'
import { authOptions } from './auth-options'

export const auth = betterAuth({ ...authOptions, database: pool })

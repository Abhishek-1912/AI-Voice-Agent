// Pure apart from reading secret files, so tests and instrumentation can load it early.
import { readFileSync } from 'node:fs'
import { hostedDatabaseProblem } from '../db/connection.mjs'

const SECRETS = ['DATABASE_URL', 'BETTER_AUTH_SECRET', 'VOICE_SERVICE_SECRET', 'RESEND_API_KEY']

type Env = Record<string, string | undefined>

/** NAME_FILE points at a mounted secret; it fills NAME unless NAME is already set. */
export function loadSecretFiles(env: Env) {
  for (const name of SECRETS) {
    const file = env[`${name}_FILE`]
    if (file && !env[name]) env[name] = readFileSync(file, 'utf8').trim()
  }
}

const isUrl = (value: string | undefined, protocols: string[]) => {
  try {
    return protocols.includes(new URL(value!).protocol)
  } catch {
    return false
  }
}

/** What is wrong with the settings. Messages never contain a value. */
export function envProblems(env: Env, production: boolean) {
  const problems: string[] = []
  if (!isUrl(env.DATABASE_URL, ['postgres:', 'postgresql:'])) problems.push('DATABASE_URL must be a postgresql:// address')
  const hosted = hostedDatabaseProblem(env.DATABASE_URL ?? '')
  if (hosted) problems.push(hosted)
  if (!env.BETTER_AUTH_SECRET || env.BETTER_AUTH_SECRET.length < 32) problems.push('BETTER_AUTH_SECRET must be at least 32 characters')
  if (!isUrl(env.BETTER_AUTH_URL, ['http:', 'https:'])) problems.push('BETTER_AUTH_URL must be the address of this website')
  if (!env.VOICE_SERVICE_SECRET || env.VOICE_SERVICE_SECRET.length < 16) problems.push('VOICE_SERVICE_SECRET must be at least 16 characters')
  if (env.VOICE_SERVICE_URL && !isUrl(env.VOICE_SERVICE_URL, ['http:', 'https:'])) problems.push('VOICE_SERVICE_URL must be an http:// address')
  if (production && !env.MAIL_OUTBOX && !(env.RESEND_API_KEY && env.MAIL_FROM))
    problems.push('Set RESEND_API_KEY and MAIL_FROM, or MAIL_OUTBOX to write emails to a folder')
  return problems
}

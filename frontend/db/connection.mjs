// How the app, the migrations and the scripts reach the database. Plain JavaScript so that all of them can share it.
import { readFileSync } from 'node:fs'

/**
 * The settings for `new pg.Pool(...)` or `new pg.Client(...)`. The address is DATABASE_URL, or the first line of the file that
 * DATABASE_URL_FILE names. A hosted database such as Supabase uses a certificate that Node does not know: put it in a file
 * and name it in DATABASE_CA_FILE. The server is still checked against it.
 * `required: false` is for the website, which is built without a database and only needs the address at its first query.
 */
export function connectionConfig(env = process.env, { required = true } = {}) {
  const connectionString = env.DATABASE_URL_FILE ? readFileSync(env.DATABASE_URL_FILE, 'utf8').trim() : env.DATABASE_URL
  if (!connectionString && required) throw new Error('DATABASE_URL is not set')
  if (!env.DATABASE_CA_FILE) return { connectionString }
  let ca
  try {
    ca = readFileSync(env.DATABASE_CA_FILE, 'utf8')
  } catch {
    throw new Error('DATABASE_CA_FILE is set, but the file cannot be read')
  }
  // pg lets `sslmode` in the address replace the ssl settings, which would throw the certificate away. So it is taken out of
  // the address here, and the settings below (encrypted, server checked against the certificate) say the same thing.
  return { connectionString: withoutSslMode(connectionString), ssl: { ca, rejectUnauthorized: true } }
}

function withoutSslMode(address) {
  try {
    const url = new URL(address)
    url.searchParams.delete('sslmode')
    return url.toString()
  } catch {
    return address
  }
}

/**
 * What is wrong with an address that points at Supabase, or null. The local database is not held to these.
 * The message never contains the address, because the address holds the password.
 */
export function hostedDatabaseProblem(address) {
  let url
  try {
    url = new URL(address)
  } catch {
    return null
  }
  if (!url.hostname.endsWith('.supabase.com') && !url.hostname.endsWith('.supabase.co')) return null
  if (url.port === '6543')
    return 'The database address uses port 6543 (transaction pooler). Use port 5432 of the session pooler, which migrations and locks need.'
  if (!['require', 'verify-full', 'verify-ca'].includes(url.searchParams.get('sslmode') ?? ''))
    return 'The database address must end with ?sslmode=require so the connection is encrypted.'
  return null
}

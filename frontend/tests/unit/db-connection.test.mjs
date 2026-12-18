// How the app reaches its database: the address, and for a hosted database (Supabase) the certificate to trust.
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import pg from 'pg'
import { connectionConfig, hostedDatabaseProblem } from '../../db/connection.mjs'

const folder = mkdtempSync(join(tmpdir(), 'dbconn-'))
const caFile = join(folder, 'ca.crt')
writeFileSync(caFile, '-----BEGIN CERTIFICATE-----\nabc\n-----END CERTIFICATE-----\n')
const addressFile = join(folder, 'database_url')
writeFileSync(addressFile, 'postgresql://u:p@db.example:5432/vaani?sslmode=require\n')

test('the address comes from DATABASE_URL, or from the file DATABASE_URL_FILE names', () => {
  assert.deepEqual(connectionConfig({ DATABASE_URL: 'postgresql://u:p@h/db' }), { connectionString: 'postgresql://u:p@h/db' })
  assert.equal(connectionConfig({ DATABASE_URL_FILE: addressFile }).connectionString, 'postgresql://u:p@db.example:5432/vaani?sslmode=require')
})

test('no address is an error that does not repeat any value', () => {
  assert.throws(() => connectionConfig({}), /DATABASE_URL is not set/)
})

test('the website can be built with no address: it is only needed when the first query is made', () => {
  assert.deepEqual(connectionConfig({}, { required: false }), { connectionString: undefined })
})

test('a certificate file makes the connection trust that certificate and still check the server', () => {
  const config = connectionConfig({ DATABASE_URL: 'postgresql://u:p@h/db', DATABASE_CA_FILE: caFile })
  assert.match(config.ssl.ca, /BEGIN CERTIFICATE/)
  assert.equal(config.ssl.rejectUnauthorized, true)
})

test('with a certificate file the address\'s sslmode is dropped, because pg would let it replace the certificate', () => {
  const config = connectionConfig({ DATABASE_URL: 'postgresql://u:p@h:5432/db?sslmode=require&application_name=x', DATABASE_CA_FILE: caFile })
  assert.equal(config.connectionString, 'postgresql://u:p@h:5432/db?application_name=x')
  // The proof: pg keeps the certificate.
  assert.match(new pg.Client(config).connectionParameters.ssl.ca, /BEGIN CERTIFICATE/)
  assert.equal(connectionConfig({ DATABASE_URL: 'postgresql://u:p@h/db?sslmode=require', DATABASE_CA_FILE: caFile }).connectionString, 'postgresql://u:p@h/db')
})

test('a certificate file that cannot be read stops the start with a clear message', () => {
  assert.throws(() => connectionConfig({ DATABASE_URL: 'postgresql://u:p@h/db', DATABASE_CA_FILE: join(folder, 'missing.crt') }), /DATABASE_CA_FILE/)
})

test('the hosted database is checked: Supabase needs a secure connection and the session or direct port', () => {
  const ok = 'postgresql://postgres.abc:pw@aws-0-ap-south-1.pooler.supabase.com:5432/postgres?sslmode=require'
  assert.equal(hostedDatabaseProblem(ok), null)
  assert.match(hostedDatabaseProblem(ok.replace('?sslmode=require', '')), /sslmode=require/)
  assert.match(hostedDatabaseProblem(ok.replace(':5432', ':6543')), /6543/)
  assert.equal(hostedDatabaseProblem('postgresql://vaani:pw@db:5432/vaani'), null) // the local database is not held to these
  assert.equal(hostedDatabaseProblem('not an address'), null) // the other check reports that
})

test('the problem text never contains the password', () => {
  const problem = hostedDatabaseProblem('postgresql://postgres.abc:hunter2@aws-0-ap-south-1.pooler.supabase.com:6543/postgres?sslmode=require')
  assert.ok(problem && !problem.includes('hunter2'))
})

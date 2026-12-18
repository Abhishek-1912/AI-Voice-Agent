// The integration tests create and delete databases, so they must never reach a hosted one.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { testDatabaseServer } from '../integration/local-database.mjs'

const local = 'postgresql://u:p@127.0.0.1:5434/vaani'
const hosted = 'postgresql://u:secret-word@aws-1.pooler.supabase.com:5432/postgres'

test('a database on this computer is accepted', () => {
  for (const host of ['localhost', '127.0.0.1', '[::1]']) {
    const address = `postgresql://u:p@${host}:5432/postgres`
    assert.equal(testDatabaseServer({ TEST_DATABASE_SERVER: address }, ''), address)
  }
  assert.equal(testDatabaseServer({}, `OTHER=1\nDATABASE_URL="${local}"\n`), local)
})

test('a hosted database is refused, wherever its address comes from, without showing the password', () => {
  for (const [env, file] of [
    [{}, `DATABASE_URL=${hosted}\n`],
    [{ TEST_DATABASE_SERVER: hosted }, `DATABASE_URL=${local}\n`],
    [{}, `TEST_DATABASE_SERVER=${hosted}\nDATABASE_URL=${local}\n`],
    [{ TEST_DATABASE_SERVER: `${local}?host=db.example` }, ''],
  ]) {
    assert.throws(
      () => testDatabaseServer(env, file),
      (error) => /only run on a database on this computer/.test(error.message) && !error.message.includes('secret-word'),
    )
  }
})

test('TEST_DATABASE_SERVER in the settings file is used before a hosted DATABASE_URL', () => {
  assert.equal(testDatabaseServer({}, `DATABASE_URL=${hosted}\nTEST_DATABASE_SERVER=${local}\n`), local)
})

test('no address, or one that cannot be read, is refused', () => {
  assert.throws(() => testDatabaseServer({}, ''), /TEST_DATABASE_SERVER/)
  assert.throws(() => testDatabaseServer({ TEST_DATABASE_SERVER: 'not an address' }, ''), /only run on a database on this computer/)
})

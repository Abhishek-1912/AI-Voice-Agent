// The backup scripts keep the database password out of the command line, wherever the address carries it.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

const lib = fileURLToPath(new URL('../../../scripts/lib-db.sh', import.meta.url))
const read = (address) =>
  execFileSync('sh', ['-c', `set -eu; . '${lib}'; use_database; printf '%s\\n%s' "$database_url" "\${PGPASSWORD:-}"`], {
    env: { PATH: process.env.PATH, DATABASE_URL: address },
    encoding: 'utf8',
  }).split('\n')

test('a password written after the question mark is moved out too', () => {
  assert.deepEqual(read('postgresql://keeper@db.example/vaani?password=s%40cret&sslmode=require'), [
    'postgresql://keeper@db.example/vaani?sslmode=require',
    's@cret',
  ])
  assert.deepEqual(read('postgresql://db.example/vaani?sslmode=require&password=two'), ['postgresql://db.example/vaani?sslmode=require', 'two'])
  assert.deepEqual(read('postgresql://db.example/vaani?password=three'), ['postgresql://db.example/vaani', 'three'])
})

test('an address without one is left as it was', () => {
  assert.deepEqual(read('postgresql://keeper:pw@db.example:5432/vaani?sslmode=require'), ['postgresql://keeper@db.example:5432/vaani?sslmode=require', 'pw'])
})

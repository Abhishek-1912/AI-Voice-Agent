import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { envProblems, loadSecretFiles } from '../../lib/env.ts'

const good = {
  DATABASE_URL: 'postgresql://u:p@localhost/db',
  BETTER_AUTH_SECRET: 'x'.repeat(32),
  BETTER_AUTH_URL: 'https://app.example.test',
  VOICE_SERVICE_SECRET: 'y'.repeat(32),
  RESEND_API_KEY: 'key',
  MAIL_FROM: 'a@example.test',
}

test('complete settings have no problems', () => assert.deepEqual(envProblems(good, true), []))

test('each missing or weak setting is named, without its value', () => {
  const problems = envProblems({ BETTER_AUTH_SECRET: 'short-secret', BETTER_AUTH_URL: 'nonsense' }, true).join('\n')
  for (const name of ['DATABASE_URL', 'BETTER_AUTH_SECRET', 'BETTER_AUTH_URL', 'VOICE_SERVICE_SECRET', 'RESEND_API_KEY']) assert.match(problems, new RegExp(name))
  assert.equal(problems.includes('short-secret'), false)
})

test('a mail folder is enough where no email service is wanted', () => {
  assert.deepEqual(envProblems({ ...good, RESEND_API_KEY: '', MAIL_FROM: '', MAIL_OUTBOX: '/tmp/mail' }, true), [])
  assert.deepEqual(envProblems({ ...good, RESEND_API_KEY: '', MAIL_FROM: '' }, false), [])
})

test('NAME_FILE fills NAME from a mounted secret, and a set value wins', () => {
  const file = path.join(mkdtempSync(path.join(tmpdir(), 'env-')), 's')
  writeFileSync(file, 'from-file\n')
  const env = { BETTER_AUTH_SECRET_FILE: file, DATABASE_URL: 'kept', DATABASE_URL_FILE: file }
  loadSecretFiles(env)
  assert.equal(env.BETTER_AUTH_SECRET, 'from-file')
  assert.equal(env.DATABASE_URL, 'kept')
})

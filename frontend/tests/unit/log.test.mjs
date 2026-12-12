import assert from 'node:assert/strict'
import { test } from 'node:test'
import { logLine } from '../../lib/log.ts'

test('one JSON line with the event and fields', () => {
  const line = JSON.parse(logLine('info', 'call.created', { callId: 3 }))
  assert.deepEqual([line.level, line.service, line.event, line.callId], ['info', 'web', 'call.created', 3])
})

test('database errors lose the values that were being saved', () => {
  const error = new Error('Failed query: insert into leads values ($1, $2)\nparams: Ravi,+919876543210')
  const line = logLine('error', 'request.failed', { error })
  assert.match(line, /Failed query: insert into leads/)
  assert.equal(/Ravi|9876543210/.test(line), false)
})

import assert from 'node:assert/strict'
import { test } from 'node:test'
import { toCsv } from '../../lib/csv.ts'
import { parseCsv } from '../../lib/leads-import.ts'

test('a file starts with a byte order mark and has one line per row, ending in CRLF', () => {
  const text = toCsv(['Name', 'Phone'], [['Ravi', '+919876543210']])
  assert.equal(text, '﻿Name,Phone\r\nRavi,+919876543210\r\n')
})

test('commas, quotes and line breaks are quoted and can be read back', () => {
  const rows = [['Rao, K.', 'said "hi"\nthen left', 'plain']]
  assert.deepEqual(parseCsv(toCsv(['a', 'b', 'c'], rows)).slice(1), rows)
})

test('Telugu and Hindi text is kept as it is', () => {
  assert.match(toCsv(['n'], [['రవి'], ['रवि']]), /రవి\r\nरवि/)
})

test('a cell that a spreadsheet would run as a formula is made harmless', () => {
  const [, ...rows] = parseCsv(toCsv(['n'], [['=HYPERLINK("http://x","y")'], ['+cmd|x'], ['-1+1'], ['@SUM(1)'], ['\tx']]))
  for (const [cell] of rows) assert.match(cell, /^'/, cell)
})

test('phone numbers and plain numbers are not changed', () => {
  const [, ...rows] = parseCsv(toCsv(['n'], [['+919876543210'], ['-5'], ['98765 43210'], [42], [null], [undefined]]))
  assert.deepEqual(rows, [['+919876543210'], ['-5'], ['98765 43210'], ['42'], [''], ['']])
})

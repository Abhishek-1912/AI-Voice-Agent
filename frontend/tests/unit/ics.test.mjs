import assert from 'node:assert/strict'
import { test } from 'node:test'
import { toIcs } from '../../lib/ics.ts'

const event = { id: 7, title: 'Ravi', details: 'Phone: +919876543210', startsAt: new Date('2030-01-02T05:30:00Z'), createdAt: new Date('2029-12-30T00:00:00Z'), confirmed: false }

test('an appointment becomes a 30 minute event', () => {
  const lines = toIcs('City Clinic', [event]).split('\r\n')
  assert.equal(lines[0], 'BEGIN:VCALENDAR')
  assert.equal(lines.at(-2), 'END:VCALENDAR')
  for (const line of ['X-WR-CALNAME:City Clinic', 'UID:appointment-7@upliftcalls', 'DTSTAMP:20291230T000000Z', 'DTSTART:20300102T053000Z',
    'DTEND:20300102T060000Z', 'SUMMARY:Ravi', 'DESCRIPTION:Phone: +919876543210', 'STATUS:TENTATIVE'])
    assert.ok(lines.includes(line), line)
  assert.ok(toIcs('x', [{ ...event, confirmed: true }]).includes('STATUS:CONFIRMED'))
})

test('a name cannot add lines or break the file', () => {
  const text = toIcs('A, B; C', [{ ...event, title: 'x\r\nEND:VEVENT\\ , ;' }])
  assert.ok(text.includes('X-WR-CALNAME:A\\, B\\; C\r\n'))
  assert.ok(text.includes('SUMMARY:x\\nEND:VEVENT\\\\ \\, \\;\r\n'))
})

test('long lines are folded to 75 bytes without cutting a letter in two', () => {
  const title = 'రవి కుమార్ '.repeat(20)
  const text = toIcs('x', [{ ...event, title }])
  for (const line of text.split('\r\n')) assert.ok(Buffer.byteLength(line) <= 75, line)
  assert.ok(text.replaceAll('\r\n ', '').includes(`SUMMARY:${title}`))
})

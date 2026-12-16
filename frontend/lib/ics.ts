// Pure, so tests can load it with plain Node. Appointments as a calendar file (RFC 5545).
export type CalendarEvent = { id: number; title: string; details: string; startsAt: Date; createdAt: Date; confirmed: boolean }

const SLOT_MINUTES = 30
const stamp = (date: Date) => date.toISOString().replace(/[-:]|\.\d{3}/g, '')
// Typed words must stay one value: no line breaks, and the separators escaped.
const text = (value: string) => value.replace(/[\\;,]/g, '\\$&').replace(/\r\n|\r|\n/g, '\\n')

/** A line holds 75 bytes at most; the rest goes on following lines that start with a space. */
function fold(line: string) {
  const parts = ['']
  let used = 0
  for (const letter of line) {
    const size = Buffer.byteLength(letter)
    if (used + size > 75) {
      parts.push(' ')
      used = 1
    }
    parts[parts.length - 1] += letter
    used += size
  }
  return parts.join('\r\n')
}

export function toIcs(name: string, events: CalendarEvent[]) {
  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//UpliftCalls//Appointments//EN',
    `X-WR-CALNAME:${text(name)}`,
    ...events.flatMap((e) => [
      'BEGIN:VEVENT',
      `UID:appointment-${e.id}@upliftcalls`,
      `DTSTAMP:${stamp(e.createdAt)}`,
      `DTSTART:${stamp(e.startsAt)}`,
      `DTEND:${stamp(new Date(e.startsAt.getTime() + SLOT_MINUTES * 60_000))}`,
      `SUMMARY:${text(e.title)}`,
      `DESCRIPTION:${text(e.details)}`,
      `STATUS:${e.confirmed ? 'CONFIRMED' : 'TENTATIVE'}`,
      'END:VEVENT',
    ]),
    'END:VCALENDAR',
    '',
  ]
    .map(fold)
    .join('\r\n')
}

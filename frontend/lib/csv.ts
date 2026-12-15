// Pure, so tests can load it with plain Node. Writes a table as a CSV file that opens correctly in Excel and Google Sheets.

type Cell = string | number | null | undefined

// A cell starting with one of these may be run as a formula by a spreadsheet. Plain numbers and phone numbers are left alone.
const risky = /^[=+\-@\t\r]/
const number = /^[+-]?\d[\d\s().-]*$/

function cell(value: Cell) {
  let text = value === null || value === undefined ? '' : String(value)
  if (risky.test(text) && !number.test(text)) text = `'${text}`
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text
}

/** The byte order mark makes Excel read Telugu and Hindi correctly. Lines end in CRLF, as the standard says. */
export function toCsv(headers: string[], rows: Cell[][]) {
  return '﻿' + [headers, ...rows].map((row) => row.map(cell).join(',') + '\r\n').join('')
}

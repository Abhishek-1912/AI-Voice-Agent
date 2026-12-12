// Pure functions for reading a customer list. No imports, so they can be tested with plain Node.

export const MAX_ROWS = 2000

/** Returns +91XXXXXXXXXX for an Indian mobile number, or null. */
export function indianMobile(raw: string) {
  if (!/^[\d\s()+-]+$/.test(raw.trim())) return null
  let digits = raw.replace(/\D/g, '')
  if (digits.length === 12 && digits.startsWith('91')) digits = digits.slice(2)
  else if (digits.length === 11 && digits.startsWith('0')) digits = digits.slice(1)
  return /^[6-9]\d{9}$/.test(digits) ? `+91${digits}` : null
}

export function parseCsv(text: string): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let cell = ''
  let quoted = false
  const source = text.replace(/^﻿/, '')
  for (let i = 0; i < source.length; i++) {
    const c = source[i]
    if (quoted) {
      if (c !== '"') cell += c
      else if (source[i + 1] === '"') cell += source[++i]
      else quoted = false
    } else if (c === '"' && cell === '') quoted = true
    else if (c === ',') {
      row.push(cell)
      cell = ''
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && source[i + 1] === '\n') i++
      row.push(cell)
      rows.push(row)
      row = []
      cell = ''
    } else cell += c
  }
  if (cell !== '' || row.length) rows.push([...row, cell])
  return rows
}

export type ImportRow = { name: string; phone: string; consent: 'Verified' | 'Missing'; interest: string | null; budget: string | null }

export function readLeads(text: string) {
  const [header = [], ...lines] = parseCsv(text)
  const columns = header.map((h) => h.trim().toLowerCase())
  if (!columns.includes('name') || !columns.includes('phone'))
    throw new Error('The first line must have the column names "name" and "phone"')
  if (lines.length > MAX_ROWS) throw new Error(`Upload at most ${MAX_ROWS} rows at a time`)

  const rows: ImportRow[] = []
  const rejected: string[] = []
  const seen = new Set<string>()
  let repeated = 0

  lines.forEach((line, i) => {
    if (line.every((v) => !v.trim())) return
    const get = (column: string) => (line[columns.indexOf(column)] ?? '').trim()
    const name = get('name').slice(0, 120)
    const phone = indianMobile(get('phone'))
    const reason = !name ? 'name is empty' : !phone ? `"${get('phone').slice(0, 30)}" is not a 10-digit mobile number` : ''
    if (reason || !phone) return void rejected.push(`Row ${i + 2}: ${reason}`)
    if (seen.has(phone)) return void repeated++
    seen.add(phone)
    rows.push({
      name,
      phone,
      consent: ['yes', 'verified'].includes(get('consent').toLowerCase()) ? 'Verified' : 'Missing',
      interest: get('interest').slice(0, 120) || null,
      budget: get('budget').slice(0, 60) || null,
    })
  })

  return { rows, rejected, repeated }
}

// Pure, so tests can load it with plain Node. What counts as evidence of consent.
export const methods = {
  website_form: 'Website form',
  phone_call: 'Phone call',
  in_person: 'In person',
  written: 'Signed or written',
  message: 'Message (SMS, WhatsApp, email)',
} as const
export type Method = keyof typeof methods

export const WORDING_MAX = 500
export type Status = 'granted' | 'withdrawn'
export type Evidence = { method: Method; wording: string; obtainedOn: string }

/** The calendar date in India, as YYYY-MM-DD. */
export const todayInIndia = (now = new Date()) => now.toLocaleDateString('sv', { timeZone: 'Asia/Kolkata' })

const realDate = (value: string) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const date = new Date(`${value}T00:00:00Z`)
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value && value >= '2000-01-01'
}

/** Checks what someone typed. Nothing is filled in for them except the date, which left empty means today. */
export function evidenceFrom(
  status: Status,
  input: { method: string; wording: string; obtainedOn: string },
  today = todayInIndia(),
): { ok: true; evidence: Evidence } | { ok: false; error: string } {
  const method = input.method as Method
  const wording = input.wording.trim()
  const obtainedOn = input.obtainedOn.trim() || today
  const no = (error: string) => ({ ok: false as const, error })
  if (!Object.hasOwn(methods, method)) return no('Choose how they told you.')
  if (status === 'granted' && !wording) return no('Write what they agreed to.')
  if (wording.length > WORDING_MAX) return no(`Keep what they agreed to under ${WORDING_MAX} characters.`)
  if (!realDate(obtainedOn)) return no('Enter a valid date.')
  if (obtainedOn > today) return no('The date cannot be in the future.')
  return { ok: true, evidence: { method, wording, obtainedOn } }
}

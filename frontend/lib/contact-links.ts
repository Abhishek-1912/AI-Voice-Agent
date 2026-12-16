// Pure, so tests can load it with plain Node. Links that open the team's own WhatsApp, phone or calendar.
// Nothing is sent from the app: the person using it presses send, call or save.

/** Digits with the country code, or null when the number is hidden, missing or unclear. */
export function internationalNumber(phone: string): string | null {
  const typed = phone.trim()
  if (!/^\+?[0-9\s-]+$/.test(typed)) return null
  const digits = typed.replace(/\D/g, '')
  if (typed.startsWith('+')) return digits.length >= 8 && digits.length <= 15 ? digits : null
  const local = digits.replace(/^0/, '')
  if (/^[6-9]\d{9}$/.test(local)) return `91${local}`
  return /^91[6-9]\d{9}$/.test(digits) ? digits : null
}

export function whatsappLink(phone: string, message: string): string | null {
  const number = internationalNumber(phone)
  return number && `https://wa.me/${number}?text=${encodeURIComponent(message)}`
}

export function telLink(phone: string): string | null {
  const number = internationalNumber(phone)
  return number && `tel:+${number}`
}

const stamp = (date: Date) => date.toISOString().replace(/[-:]|\.\d{3}/g, '')

/** A filled-in Google Calendar event. The phone number is left out, so it is not sent to Google. */
export function calendarLink({ name, business, startsAt }: { name: string; business: string; startsAt: Date }): string {
  const ends = new Date(startsAt.getTime() + 30 * 60_000)
  const query = new URLSearchParams({
    action: 'TEMPLATE',
    text: `Appointment: ${name}`,
    dates: `${stamp(startsAt)}/${stamp(ends)}`,
    details: `Booked through ${business}`,
  })
  return `https://calendar.google.com/calendar/render?${query}`
}

/** The same rule as for calls from the app: consent is recorded, and the person is not marked Do Not Contact. */
export const mayContact = (lead: { consent: string; stage: string; suppressed?: boolean }) =>
  !lead.suppressed && lead.consent === 'Verified' && lead.stage !== 'Do Not Contact'

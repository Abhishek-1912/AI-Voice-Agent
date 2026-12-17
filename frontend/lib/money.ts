// Pure, so tests can load it with plain Node. Money is kept as whole paise.

/** The most one recorded payment may be: one crore rupees. */
const MOST = 1_00_00_000 * 100

export const paymentMethods = ['upi', 'bank', 'cash', 'card', 'other'] as const

/** What a person typed, such as "1,500.50", as paise. Null when it is not an amount above zero. */
export function parseRupees(typed: string): number | null {
  const found = /^(\d{1,9})(?:\.(\d{1,2}))?$/.exec(typed.replace(/[₹,\s]/g, ''))
  if (!found) return null
  const paise = Number(found[1]) * 100 + Number((found[2] ?? '').padEnd(2, '0'))
  return paise > 0 && paise <= MOST ? paise : null
}

export const rupees = (paise: number) =>
  `₹${(paise / 100).toLocaleString('en-IN', { minimumFractionDigits: paise % 100 ? 2 : 0, maximumFractionDigits: 2 })}`

/** What a minute of calling costs when neither the business nor the settings say: 6 rupees. */
export const STANDARD_PRICE = 600

/** Free credit for a new business, once: 100 rupees. */
export const WELCOME_PAISE = 100 * 100

/** The free credit set by the owner, else the standard one. */
export function welcomePaise(env: Record<string, string | undefined>) {
  const set = Number(env.WELCOME_PAISE || NaN)
  return Number.isInteger(set) && set >= 0 ? set : WELCOME_PAISE
}

/** A practice call (TEST MODE): no phone company and no real caller, so it is never charged to the wallet. */
export const PRACTICE_CAMPAIGN = 'Practice call'

/** Paise for a call of this length, rounded up so a call is never given away. A price of 0 means no charge. */
export const callCost = (seconds: number, perMinute: number) => Math.ceil((Math.max(seconds, 0) * Math.max(perMinute, 0)) / 60)

/** The most seconds a balance pays for, never more than it holds. */
export function affordableSeconds(balancePaise: number, perMinute: number) {
  if (perMinute <= 0) return Infinity
  return balancePaise <= 0 ? 0 : Math.floor((balancePaise * 60) / perMinute)
}

/** The business's own price, else CALL_PRICE_PAISE, else the standard one. 0 is a real price: free. */
export function pricePerMinute(own: number | null, env: Record<string, string | undefined>) {
  if (own !== null) return own
  const set = Number(env.CALL_PRICE_PAISE || NaN)
  return Number.isInteger(set) && set >= 0 ? set : STANDARD_PRICE
}

/** A price typed by the owner: empty means the standard price, 0 means free, up to 1000 rupees a minute. */
export function parsePrice(typed: string): { ok: true; paise: number | null } | { ok: false } {
  if (typed.trim() === '') return { ok: true, paise: null }
  const found = /^(\d{1,4})(?:\.(\d{1,2}))?$/.exec(typed.replace(/[₹,\s]/g, ''))
  if (!found) return { ok: false }
  const paise = Number(found[1]) * 100 + Number((found[2] ?? '').padEnd(2, '0'))
  return paise <= 1000 * 100 ? { ok: true, paise } : { ok: false }
}

/** A balance below this many paise is low: it pays for fewer than 10 minutes (LOW_BALANCE_MINUTES). 0 means never. */
export function lowBalanceBelow(perMinute: number, env: Record<string, string | undefined>) {
  const set = Number(env.LOW_BALANCE_MINUTES || NaN)
  const minutes = Number.isInteger(set) && set >= 0 ? set : 10
  return Math.max(perMinute, 0) * minutes
}

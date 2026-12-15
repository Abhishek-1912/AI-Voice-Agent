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

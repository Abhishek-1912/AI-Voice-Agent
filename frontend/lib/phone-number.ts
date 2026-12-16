// Pure, so tests can load it with plain Node. Phone numbers and the signature a phone company sends with a call.
import { createHmac, timingSafeEqual } from 'node:crypto'

/** A typed number as +country digits, or null when it is not a whole phone number. A number without a country is Indian. */
export function normalizeNumber(typed: string): string | null {
  const text = typed.trim()
  if (!/^\+?[\d\s()-]+$/.test(text)) return null
  const digits = text.replace(/\D/g, '')
  const indian = (rest: string) => /^[6-9]\d{9}$/.test(rest)
  if (text.startsWith('+')) {
    if (digits.startsWith('91')) return indian(digits.slice(2)) ? `+${digits}` : null
    return /^[1-9]\d{7,14}$/.test(digits) ? `+${digits}` : null
  }
  if (digits.length === 10) return indian(digits) ? `+91${digits}` : null
  if (digits.length === 12 && digits.startsWith('91')) return indian(digits.slice(2)) ? `+${digits}` : null
  return null
}

export function formatNumber(number: string) {
  const found = number.match(/^\+91(\d{5})(\d{5})$/)
  return found ? `+91 ${found[1]} ${found[2]}` : number
}

export const signBody = (secret: string, body: string) => createHmac('sha256', secret).update(body).digest('hex')

/** The phone company signs the exact text it sends. Without a secret nobody is trusted. */
export function validSignature(secret: string, body: string, signature: string | null) {
  if (!secret || !signature) return false
  const expected = Buffer.from(signBody(secret, body))
  const given = Buffer.from(signature)
  return given.length === expected.length && timingSafeEqual(given, expected)
}

export const numberStatuses = ['requested', 'active', 'paused', 'released'] as const
export type NumberStatus = (typeof numberStatuses)[number]

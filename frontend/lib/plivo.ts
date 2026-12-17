// Pure, so tests can load it with plain Node. What Plivo sends and what it is answered with.
// https://www.plivo.com/docs/voice/concepts/signature-validation (V3), and Plivo's SDK (plivo/utils/signature_v3.py).
import { createHmac, timingSafeEqual } from 'node:crypto'

/**
 * Whether Plivo sent this POST. It signs the public address it was given, then "?" and every name and value in order,
 * then "." and a one-time number. The address must have no query of its own. The header may list several signatures.
 */
export function validPlivoSignature(authToken: string, url: string, params: [string, string][], nonce: string | null, signatures: string | null) {
  if (!authToken || !nonce || !signatures) return false
  const sorted = [...params].sort(([a, x], [b, y]) => (a < b ? -1 : a > b ? 1 : x < y ? -1 : x > y ? 1 : 0))
  const signed = `${url}${sorted.length ? '?' : ''}${sorted.map(([name, value]) => name + value).join('')}.${nonce}`
  const expected = Buffer.from(createHmac('sha256', authToken).update(signed).digest('base64'))
  return signatures.split(',').some((signature) => {
    const given = Buffer.from(signature.trim())
    return given.length === expected.length && timingSafeEqual(given, expected)
  })
}

const xml = (text: string) => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;')
const response = (body: string) =>
  new Response(`<?xml version="1.0" encoding="UTF-8"?>\n<Response>${body}</Response>`, { headers: { 'Content-Type': 'text/xml; charset=utf-8' } })

/** Carry the call's audio to and from this address. The call ends when the stream does. */
export const streamTo = (url: string) =>
  response(`<Stream bidirectional="true" keepCallAlive="true" contentType="audio/x-mulaw;rate=8000">${xml(url)}</Stream>`)

/** Say this to the caller and hang up. */
export const speak = (words: string) => response(`<Speak>${xml(words)}</Speak>`)

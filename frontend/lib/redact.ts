// Pure, so tests can load it with plain Node. Hides numbers that should not be kept: payment cards, Aadhaar, PAN,
// and one-time codes, CVVs, PINs and passwords. Phone numbers, times and amounts stay: the business needs them.
// It reads digits. A number spoken as words ("four five six") is not caught, and the sound recording is not changed.

export const HIDDEN = '[hidden]'

/** Telugu and Devanagari digits as 0-9, one character for one character, so positions stay the same. */
const plain = (text: string) =>
  text.replace(/[०-९౦-౯]/g, (c) => String((c.charCodeAt(0) - (c <= '९' ? 0x966 : 0xc66)) % 10))

const DIGIT_RUN = /(?<![\d+])\d(?:[ -]?\d){11,18}(?!\d)/g
const PAN = /(?<![A-Za-z0-9])[A-Z]{5}\d{4}[A-Z](?![A-Za-z0-9])/g
// Words that mean the next few digits are secret. "pin code" is a postal code.
const SECRET_WORD =
  /\b(?:otp|o\.t\.p|one[ -]time (?:password|code|pin)|cvv|cvc|password|passcode|pin(?![ -]?code))\b|ఓటీపీ|ఓటిపి|పిన్(?!\s?కోడ్)|पासवर्ड|ओटीपी|ओ\.टी\.पी|पिन(?!\s?कोड)/i
const AADHAAR_WORD = /aadha?ar|ఆధార్|आधार/i
const CODE = /(?<!\d)\d(?:[ -]?\d){2,7}(?!\d)/g
const NEAR = 40

function luhn(digits: string) {
  let sum = 0
  for (let i = 0; i < digits.length; i++) {
    let n = Number(digits[digits.length - 1 - i])
    if (i % 2) n = n * 2 > 9 ? n * 2 - 9 : n * 2
    sum += n
  }
  return sum % 10 === 0
}

// The check digit Aadhaar numbers carry (Verhoeff).
const D = ['0123456789', '1234067895', '2340178956', '3401289567', '4012395678', '5987604321', '6598710432', '7659821043', '8765932104', '9876543210']
const P = ['0123456789', '1576283094', '5803796142', '8916043527', '9453126870', '4286573901', '2793806415', '7046913258']
const verhoeff = (digits: string) => [...digits].reverse().reduce((c, n, i) => Number(D[c][Number(P[i % 8][Number(n)])]), 0) === 0

type Span = [number, number]

function spans(text: string, secretAsked: boolean): Span[] {
  const read = plain(text)
  const found: Span[] = []
  const add = (match: RegExpMatchArray) => found.push([match.index!, match.index! + match[0].length])
  for (const match of read.matchAll(DIGIT_RUN)) {
    const digits = match[0].replace(/\D/g, '')
    const nearby = read.slice(Math.max(0, match.index - NEAR), match.index + match[0].length + NEAR)
    const phone = digits.length === 12 && /^91[6-9]/.test(digits)
    const card = digits.length >= 13 && luhn(digits)
    const aadhaar = digits.length === 12 && /^[2-9]/.test(digits) && (AADHAAR_WORD.test(nearby) || (!phone && verhoeff(digits)))
    if (card || aadhaar) add(match)
  }
  for (const match of read.matchAll(PAN)) add(match)
  for (const match of read.matchAll(CODE)) {
    if (secretAsked || SECRET_WORD.test(read.slice(Math.max(0, match.index - NEAR), match.index))) add(match)
  }
  return found.sort((a, b) => a[0] - b[0])
}

function hide(text: string, secretAsked: boolean) {
  let out = ''
  let done = 0
  for (const [from, to] of spans(text, secretAsked)) {
    if (from < done) continue
    out += text.slice(done, from) + HIDDEN
    done = to
  }
  return out + text.slice(done)
}

export const redact = (text: string) => hide(text, false)

/** A call's lines. A question about a secret code also hides the digits in the answer that follows it. */
export function redactLines<T extends { speaker: string; text: string }>(lines: T[]): T[] {
  return lines.map((line, i) => {
    const before = lines[i - 1]
    const asked = before !== undefined && before.speaker !== line.speaker && SECRET_WORD.test(before.text) && !/\d/.test(plain(before.text))
    return { ...line, text: hide(line.text, asked) }
  })
}

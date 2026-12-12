import 'server-only'
import { createHash, timingSafeEqual } from 'node:crypto'

const VOICE_URL = process.env.VOICE_SERVICE_URL ?? 'http://127.0.0.1:8766'
const secret = () => process.env.VOICE_SERVICE_SECRET ?? ''

/** A request from the app to the voice service. */
export function voice(path: string, options: { method?: 'GET' | 'POST' | 'DELETE'; body?: unknown; headers?: Record<string, string>; timeout?: number } = {}) {
  const { method = 'GET', body, headers, timeout = 60_000 } = options
  return fetch(`${VOICE_URL}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', 'X-Voice-Secret': secret(), ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(timeout),
  })
}

/** True when a request to the app really comes from the voice service. */
export function fromVoiceService(request: Request) {
  const digest = (value: string) => createHash('sha256').update(value).digest()
  return secret() !== '' && timingSafeEqual(digest(request.headers.get('x-voice-secret') ?? ''), digest(secret()))
}

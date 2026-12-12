import { log } from '@/lib/log'
import 'server-only'
import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'

type Mail = { to: string; subject: string; text: string }

/**
 * Sends through Resend when RESEND_API_KEY and MAIL_FROM are set. Without them, development
 * (or an explicit MAIL_OUTBOX folder) writes the mail to a local file so the link can be opened by hand.
 */
export async function sendMail({ to, subject, text }: Mail) {
  const { RESEND_API_KEY, MAIL_FROM, MAIL_OUTBOX, NODE_ENV } = process.env
  if (RESEND_API_KEY && MAIL_FROM) {
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${RESEND_API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: MAIL_FROM, to, subject, text }),
      signal: AbortSignal.timeout(15_000),
    })
    if (!response.ok) log('error', 'mail.failed', { status: response.status })
    return
  }
  if (NODE_ENV === 'production' && !MAIL_OUTBOX) {
    log('error', 'mail.not_configured')
    return
  }
  const folder = path.resolve(/* turbopackIgnore: true */ process.cwd(), MAIL_OUTBOX || '.mail-outbox')
  await mkdir(folder, { recursive: true, mode: 0o700 })
  const file = path.join(folder, `${Date.now()}-${crypto.randomUUID()}.json`)
  await writeFile(file, JSON.stringify({ to, subject, text }), { mode: 0o600 })
  log('info', 'mail.saved_to_folder', { subject, file })
}

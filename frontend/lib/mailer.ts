import { log } from '@/lib/log'
import { sendThroughResend, type Mail } from '@/lib/resend'
import 'server-only'
import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'

/**
 * Sends through Resend when RESEND_API_KEY and MAIL_FROM are set. Without them, development
 * (or an explicit MAIL_OUTBOX folder) writes the mail to a local file so the link can be opened by hand.
 * Returns false when the email will not arrive.
 */
export async function sendMail(mail: Mail) {
  const { to, subject, text } = mail
  const { RESEND_API_KEY, MAIL_FROM, MAIL_OUTBOX, NODE_ENV } = process.env
  if (RESEND_API_KEY && MAIL_FROM) {
    const { ok, status } = await sendThroughResend(mail, process.env)
    if (!ok) log('error', 'mail.failed', { status })
    return ok
  }
  if (NODE_ENV === 'production' && !MAIL_OUTBOX) {
    log('error', 'mail.not_configured')
    return false
  }
  const folder = path.resolve(/* turbopackIgnore: true */ process.cwd(), MAIL_OUTBOX || '.mail-outbox')
  await mkdir(folder, { recursive: true, mode: 0o700 })
  const file = path.join(folder, `${Date.now()}-${crypto.randomUUID()}.json`)
  await writeFile(file, JSON.stringify({ to, subject, text }), { mode: 0o600 })
  log('info', 'mail.saved_to_folder', { subject, file })
  return true
}

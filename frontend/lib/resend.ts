// The one request to the email provider. No app imports, so tests and the test-email script can use it.
export type Mail = { to: string; subject: string; text: string }
type Settings = Record<string, string | undefined>

/** status 0 means Resend was never reached. */
export async function sendThroughResend(mail: Mail, env: Settings, send: typeof fetch = fetch) {
  try {
    const response = await send(env.RESEND_API_URL || 'https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: env.MAIL_FROM, to: mail.to, subject: mail.subject, text: mail.text }),
      signal: AbortSignal.timeout(15_000),
    })
    return { ok: response.ok, status: response.status }
  } catch {
    return { ok: false, status: 0 }
  }
}

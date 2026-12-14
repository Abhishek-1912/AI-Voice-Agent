// Checks the email settings by sending one real message:  pnpm email:test you@example.com
import { sendThroughResend } from '../lib/resend.ts'

const to = process.argv[2]
if (!to || !process.env.RESEND_API_KEY || !process.env.MAIL_FROM) {
  console.error('Set RESEND_API_KEY and MAIL_FROM in frontend/.env.local, then: pnpm email:test you@example.com')
  process.exit(1)
}
const result = await sendThroughResend({ to, subject: 'UpliftCalls test email', text: 'Email delivery is working.' }, process.env)
console.log(result.ok ? 'Accepted by Resend. Check the inbox.' : `Not sent (status ${result.status}). Check the key and that the sender's domain is verified.`)
process.exit(result.ok ? 0 : 1)

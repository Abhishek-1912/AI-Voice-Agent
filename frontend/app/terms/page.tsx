import type { Metadata } from 'next'
import { LegalPage } from '@/components/marketing/legal-page'

export const metadata: Metadata = { title: 'Terms of use — UpliftCalls' }

const sections = [
  {
    heading: 'The service',
    body: 'UpliftCalls is software that lets a business set up an AI voice assistant and try it in the browser, and keep a list of its leads. It is in early access. It does not make or answer phone calls yet.',
  },
  {
    heading: 'Your responsibility',
    body: 'You must have permission to call every number you give us, and you must follow TRAI rules on commercial calls, including do-not-disturb preferences, and other laws that apply to your business.',
  },
  {
    heading: 'Not allowed',
    body: 'No spam, fraud, harassment, impersonation or political robocalls. Do not use the service to ask callers for passwords, OTPs or card details. We may stop an account that breaks these rules.',
  },
  {
    heading: 'AI answers',
    body: 'An AI can misunderstand or give a wrong answer. Check call summaries before you act on anything important.',
  },
  {
    heading: 'Price and payment',
    body: 'Early access is free, with a daily limit, and nothing is charged. When paid plans start, the price is shown and confirmed with you before you pay.',
  },
  {
    heading: 'Governing law',
    body: 'The laws of India apply.',
  },
]

export default function TermsPage() {
  return <LegalPage title="Terms of use" sections={sections} />
}

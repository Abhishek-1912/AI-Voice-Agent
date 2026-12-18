import type { Metadata } from 'next'
import { LegalPage } from '@/components/marketing/legal-page'
import { SUPPORT_EMAIL, SUPPORT_PHONE, SUPPORT_PHONE_LINK } from '@/lib/support'

export const metadata: Metadata = { title: 'Contact us — UpliftCalls' }

const sections = [
  {
    heading: 'Email',
    body: (
      <a href={`mailto:${SUPPORT_EMAIL}`} className="underline">
        {SUPPORT_EMAIL}
      </a>
    ),
  },
  {
    heading: 'Phone',
    body: (
      <a href={SUPPORT_PHONE_LINK} className="underline">
        {SUPPORT_PHONE}
      </a>
    ),
  },
  {
    heading: 'Business',
    body: 'Abhishek Real Estate, Hyderabad.',
  },
  {
    heading: 'Ask for a demo',
    body: 'Use the Book a demo button at the top of this page.',
  },
]

export default function ContactPage() {
  return <LegalPage title="Contact us" sections={sections} />
}

import type { Metadata } from 'next'
import { LegalPage } from '@/components/marketing/legal-page'

export const metadata: Metadata = { title: 'Contact us — UpliftCalls' }

const sections = [
  {
    heading: 'Email and phone',
    body: 'To be added before launch.',
  },
  {
    heading: 'Business address',
    body: 'To be added before launch.',
  },
  {
    heading: 'Ask for a demo',
    body: 'Use the Book a demo button at the top of this page.',
  },
]

export default function ContactPage() {
  return <LegalPage title="Contact us" sections={sections} />
}

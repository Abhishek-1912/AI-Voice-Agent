import type { Metadata } from 'next'
import { LegalPage } from '@/components/marketing/legal-page'

export const metadata: Metadata = { title: 'Contact us — UpliftCalls' }

const sections = [
  {
    heading: 'Email',
    body: (
      <a href="mailto:kolakaluru.abhishek@gmail.com" className="underline">
        kolakaluru.abhishek@gmail.com
      </a>
    ),
  },
  {
    heading: 'Phone',
    body: (
      <a href="tel:+919000112707" className="underline">
        +91 90001 12707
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

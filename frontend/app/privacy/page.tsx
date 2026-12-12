import type { Metadata } from 'next'
import { LegalPage } from '@/components/marketing/legal-page'

export const metadata: Metadata = { title: 'Privacy notice — Vaani' }

const sections = [
  {
    heading: 'What we collect',
    body: 'When you ask for a demo: your name, email, business name, phone number and expected calls. When the service is in use: the contacts a business adds, call recordings, transcripts and summaries.',
  },
  {
    heading: 'Why we use it',
    body: 'To reply to your request and to run the calls a business asks for. We do not sell personal data.',
  },
  {
    heading: 'Who else handles it',
    body: 'We will use outside providers for phone lines, speech and AI models, hosting and payments. The list will be published here before real calls start.',
  },
  {
    heading: 'How long we keep it',
    body: 'We plan to delete call recordings and transcripts after 90 days.',
  },
  {
    heading: 'Your rights',
    body: 'Under the Digital Personal Data Protection Act, 2023 you can ask to see, correct or delete your data, and you can withdraw consent. A contact for these requests will be added before launch.',
  },
]

export default function PrivacyPage() {
  return <LegalPage title="Privacy notice" sections={sections} />
}

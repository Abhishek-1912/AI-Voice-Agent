import type { Metadata } from 'next'
import { LegalPage } from '@/components/marketing/legal-page'

export const metadata: Metadata = { title: 'Privacy notice — Vaani' }

const sections = [
  {
    heading: 'What we collect',
    body: 'When you ask for a demo: your name, email, business name, phone number and expected calls. When you have an account: your name, email and business details. When the service is used: the contacts a business adds or sends in, appointments, and for each call a recording, transcript, summary and the details taken from it.',
  },
  {
    heading: 'Why we use it',
    body: 'To reply to your request and to run the calls a business asks for. We do not sell personal data.',
  },
  {
    heading: 'Who else handles it',
    body: 'Speech and text from a call are sent to Sarvam AI to understand it and answer. Account emails are sent through an email provider. The website uses Vercel Analytics to count page visits. Hosting, phone and payment providers will be listed here before they are used.',
  },
  {
    heading: 'How long we keep it',
    body: 'Call recordings, transcripts, summaries and the details taken from a call are deleted 90 days after the call. The call list (date, length, name and number), contacts and appointments stay until the business deletes them. Demo enquiries stay until you ask us to delete them. Counts of minutes used, without customer details, are kept.',
  },
  {
    heading: 'Deleting',
    body: 'A business can delete a recording, a call, a contact together with their calls and appointments, or an AI caller at any time.',
  },
  {
    heading: 'AI training',
    body: 'We do not use your recordings or transcripts to train AI models. We would ask for your separate permission first.',
  },
  {
    heading: 'Your rights',
    body: 'Under the Digital Personal Data Protection Act, 2023 you can ask to see, correct or delete your data, and you can withdraw consent. A contact for these requests will be added before launch.',
  },
]

export default function PrivacyPage() {
  return <LegalPage title="Privacy notice" sections={sections} />
}

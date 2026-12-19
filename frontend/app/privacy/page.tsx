import type { Metadata } from 'next'
import { connection } from 'next/server'
import { LegalPage } from '@/components/marketing/legal-page'
import { RETENTION_DAYS } from '@/lib/retention'

export const metadata: Metadata = { title: 'Privacy notice — UpliftCalls' }

const sections = (days: number) => [
  {
    heading: 'What we collect',
    body: 'When you ask for a demo: your name, email, business name, phone number and expected calls. When you have an account: your name, email and business details. When the service is used: the contacts a business adds or sends in, appointments, the notes and answers a business writes for its AI employees, and for each call a recording, transcript, summary, the details taken from it and any request to be called back. Test cases a business writes for its AI employees are saved with their last answers; what is typed in a typing test is not saved.',
  },
  {
    heading: 'Why we use it',
    body: 'To reply to your request and to run the calls a business asks for. We do not sell personal data.',
  },
  {
    heading: 'Who else handles it',
    body: 'Speech and text from a call, and text typed in a test, are sent to Sarvam AI to understand it and answer. Account emails are sent through an email provider. The website uses Vercel Analytics to count page visits. Hosting, phone and payment providers will be listed here before they are used.',
  },
  {
    heading: 'How long we keep it',
    body: `Call recordings, transcripts, summaries and the details taken from a call are deleted ${days} days after the call. The call list (date, length, name and number), contacts and appointments stay until the business deletes them or is itself deleted. Demo enquiries stay until you ask us to delete them. Counts of minutes used, without customer details, are kept.`,
  },
  {
    heading: 'Deleting',
    body: 'A business can delete a recording, a call, a contact together with their calls and appointments, or an AI employee (after archiving it) at any time.',
  },
  {
    heading: 'Deleting a whole business',
    body: 'Only an owner can ask for this. Calls and integrations stop at once, and nothing is removed for 30 days, so an owner can change their mind. After that the business, its contacts, calls, transcripts, recordings, appointments, AI callers and invitations are removed for good and cannot be brought back. We keep the date and length of each call, without names or numbers, for accounting, and a record that the deletion happened. Demo enquiries are separate: ask us to remove them.',
  },
  {
    heading: 'Deleting your account',
    body: 'You can delete your account on the Account page. Your name, email, password and sign-ins are removed at once. If you were given free joining credit, we keep a scrambled form (a hash) of your email so that it is not given twice. The only owner of a business must first add another owner or delete the business. Information a business holds about its contacts stays with that business.',
  },
  {
    heading: 'Copies elsewhere',
    body: 'Deleted information can remain for a while in database backups and in the records of the providers that handled it, such as the speech and email providers.',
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

export default async function PrivacyPage() {
  await connection()
  return <LegalPage title="Privacy notice" sections={sections(RETENTION_DAYS)} />
}

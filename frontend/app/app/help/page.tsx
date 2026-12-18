import Link from 'next/link'
import { Mail, Phone } from 'lucide-react'
import { PageHeader, Panel } from '@/components/workspace/primitives'
import { SameBusiness } from '@/components/workspace/same-business'
import { SUPPORT_EMAIL, SUPPORT_PHONE, SUPPORT_PHONE_LINK } from '@/lib/support'
import { requireWorkspace } from '@/lib/workspace'

const steps = [
  { href: '/app/business', title: 'Add your business info', body: 'Name, hours, address and prices.' },
  { href: '/app/agents', title: 'Create and publish an AI employee', body: 'Start from a template, then make it yours.' },
  { href: '/app/agents', title: 'Try a test call', body: 'Open your AI employee and talk to it in the browser.' },
  { href: '/app/leads', title: 'Add your leads', body: 'One by one, from a CSV file, or through your enquiry link.' },
  { href: '/app/do-not-call', title: 'Set calling hours', body: 'Choose the days, hours and holidays.' },
  { href: '/app/campaigns', title: 'Run a campaign', body: 'Campaigns run in TEST MODE for now.' },
]

const questions = [
  {
    q: 'Why did my phone not ring?',
    a: 'Real phone calls are not available yet. Campaigns run in TEST MODE: no phone rings, nothing is charged, and the results are made up.',
  },
  {
    q: 'Why was a lead skipped?',
    a: 'A lead is called only with recorded consent and only if the number is not on your Do Not Call list. The campaign page shows the reason next to each person.',
  },
  {
    q: 'Why is a campaign waiting?',
    a: 'It waits outside your calling hours, on days you switched off and on holidays. It also waits when a number has been called as often as allowed.',
  },
  {
    q: 'How do I add someone from my team?',
    a: 'Open Team, invite them by email and choose their role.',
  },
  {
    q: 'How do I delete my account?',
    a: 'Open Account. The delete option is at the bottom of that page.',
  },
]

export default async function HelpPage() {
  const { id } = await requireWorkspace()
  return (
    <>
      <SameBusiness id={id} />
      <PageHeader title="Help" description="Getting started, common questions and how to reach us." />
      <div className="grid gap-4 xl:grid-cols-2">
        <Panel title="Getting started">
          <ol className="divide-y divide-border">
            {steps.map((step, i) => (
              <li key={step.title} className="flex gap-3 px-5 py-3.5">
                <span aria-hidden="true" className="flex size-6 shrink-0 items-center justify-center rounded-full bg-accent text-xs font-bold text-primary">
                  {i + 1}
                </span>
                <span>
                  <Link href={step.href} className="block text-sm font-semibold underline-offset-4 hover:underline">
                    {step.title}
                  </Link>
                  <span className="block text-sm text-muted-foreground">{step.body}</span>
                </span>
              </li>
            ))}
          </ol>
        </Panel>
        <div className="flex flex-col gap-4">
          <Panel title="Contact us">
            <div className="flex flex-col gap-3 px-5 py-4 text-sm">
              <a href={`mailto:${SUPPORT_EMAIL}`} className="flex items-center gap-2.5 break-all underline-offset-4 hover:underline">
                <Mail className="size-4 shrink-0 text-primary" aria-hidden="true" />
                {SUPPORT_EMAIL}
              </a>
              <a href={SUPPORT_PHONE_LINK} className="flex items-center gap-2.5 underline-offset-4 hover:underline">
                <Phone className="size-4 shrink-0 text-primary" aria-hidden="true" />
                {SUPPORT_PHONE}
              </a>
              <p className="text-muted-foreground">Tell us your business name and what you were doing when the problem happened.</p>
            </div>
          </Panel>
          <Panel title="Common questions">
            <div className="divide-y divide-border">
              {questions.map((item) => (
                <details key={item.q} className="px-5 py-3.5 text-sm">
                  <summary className="cursor-pointer font-semibold">{item.q}</summary>
                  <p className="pt-2 leading-relaxed text-muted-foreground">{item.a}</p>
                </details>
              ))}
            </div>
          </Panel>
        </div>
      </div>
    </>
  )
}

import type { Metadata } from 'next'
import Link from 'next/link'
import { SiteFooter } from '@/components/marketing/site-footer'
import { SiteHeader } from '@/components/marketing/site-header'
import { buttonVariants } from '@/components/ui/button'

export const metadata: Metadata = {
  title: 'Features — UpliftCalls',
  description: 'What UpliftCalls does today: AI employees in Telugu, Hindi and English, call records, leads, appointments and follow-ups.',
}

// Only what is built. Anything else goes under "Not available yet".
const groups = [
  {
    title: 'Your AI employee',
    items: ['Telugu, Hindi and English', 'Ready examples to start from', 'Your own notes and answers as its knowledge', 'Test by typing or talking in the browser, then publish', 'It always says it is an AI and that the call is recorded'],
  },
  { title: 'Every call', items: ['Recording and transcript', 'A short summary and the details collected', 'What the caller wanted and how they felt, as the AI reads it', 'Card and ID numbers are hidden in the text'] },
  { title: 'Your customers', items: ['Add by hand, from a CSV file or from your website form', 'Edit, add notes and set follow-ups', 'Appointments with WhatsApp, phone and calendar buttons', 'Proof of consent and a Do Not Call list', 'Practice campaigns in test mode: no phone rings', 'WhatsApp templates in test mode: messages are written, not sent', 'CRM link for Zoho and HubSpot in test mode'] },
  { title: 'Your business', items: ['Team members with roles', 'A rupee wallet with every charge listed', 'Email reminders and a morning summary', 'CSV downloads and webhooks to your other tools'] },
]

const missing = ['Real phone calls (calls run in the browser today)', 'Calling a list of customers on real phones', 'Online payment', 'Real WhatsApp sending', 'Real CRM sending']

export default function FeaturesPage() {
  return (
    <>
      <SiteHeader />
      <main className="mx-auto max-w-6xl px-4 py-16 md:px-6">
        <h1 className="text-3xl font-semibold tracking-tight md:text-4xl">What UpliftCalls does today</h1>
        <p className="mt-3 max-w-2xl text-muted-foreground">An early version. You can try it in your browser.</p>
        <div className="mt-10 grid gap-6 md:grid-cols-2">
          {groups.map((group) => (
            <section key={group.title} className="rounded-2xl border border-border bg-card p-6">
              <h2 className="text-xl font-semibold">{group.title}</h2>
              <ul className="mt-4 flex flex-col gap-2 text-sm">
                {group.items.map((item) => (
                  <li key={item} className="flex gap-3">
                    <span className="mt-2 size-1.5 shrink-0 rounded-full bg-signal" aria-hidden="true" />
                    {item}
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
        <section className="mt-6 rounded-2xl border border-dashed border-border p-6">
          <h2 className="text-xl font-semibold">Not available yet</h2>
          <ul className="mt-4 flex flex-col gap-2 text-sm text-muted-foreground">
            {missing.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </section>
        <Link href="/signup" className={`${buttonVariants({ size: 'lg' })} mt-10`}>
          Try it
        </Link>
      </main>
      <SiteFooter />
    </>
  )
}

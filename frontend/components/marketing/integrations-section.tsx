import { Waveform } from '@/components/logo'
import { CalendarDays, Mail, MessageSquare, Phone, Users, Webhook } from 'lucide-react'

const tools = [
  { icon: Webhook, name: 'Website forms', ready: true },
  { icon: Mail, name: 'Email', ready: true },
  { icon: Users, name: 'CRM', ready: false },
  { icon: CalendarDays, name: 'Calendar', ready: true },
  { icon: Phone, name: 'Phone numbers', ready: false },
  { icon: MessageSquare, name: 'WhatsApp', ready: true },
]

// Where each tool sits around the circle on wider screens, in the order above.
const places = [
  'sm:top-0 sm:left-1/2',
  'sm:top-[18%] sm:left-[86%]',
  'sm:top-[58%] sm:left-[86%]',
  'sm:top-[76%] sm:left-1/2',
  'sm:top-[58%] sm:left-[14%]',
  'sm:top-[18%] sm:left-[14%]',
]

export function IntegrationsSection() {
  return (
    <section id="integrations" className="overflow-hidden border-y border-border bg-card">
      <div className="mx-auto grid max-w-6xl items-center gap-10 px-4 py-20 md:px-6 lg:grid-cols-[1fr_1.3fr]">
        <div className="flex flex-col gap-4">
          <p className="text-[11px] font-extrabold tracking-[0.14em] text-primary uppercase">Works with your tools</p>
          <h2 className="text-3xl font-extrabold text-balance md:text-4xl">
            AI that fits <span className="text-primary">how you work.</span>
          </h2>
          <p className="leading-relaxed text-muted-foreground">
            Website enquiries and email alerts work today, with one-click WhatsApp and Google Calendar buttons for your team. The others are planned.
          </p>
        </div>
        <div className="relative sm:mx-auto sm:size-[30rem]">
          <span aria-hidden="true" className="orbit-spin-slow absolute inset-[4.5rem] hidden rounded-full border border-dashed border-primary/30 sm:block">
            <span className="absolute -top-1 left-1/2 size-2 rounded-full bg-primary" />
          </span>
          <span aria-hidden="true" className="orbit-spin-back absolute inset-[2rem] hidden rounded-full border border-dashed border-border sm:block">
            <span className="absolute top-1/2 -right-1 size-2 rounded-full bg-signal" />
          </span>
          <span aria-hidden="true" className="core-breathe absolute top-1/2 left-1/2 hidden size-20 -translate-1/2 items-center justify-center rounded-3xl bg-primary text-primary-foreground sm:flex">
            <Waveform animated bars={6} className="h-7" />
          </span>
          <ul className="grid grid-cols-2 gap-3 sm:block sm:size-full">
            {tools.map((t, i) => (
              <li key={t.name} className={`sm:absolute sm:w-32 sm:-translate-x-1/2 ${places[i]}`}>
                <div className={`flex flex-col items-center gap-2 rounded-2xl border border-border bg-background p-4 text-center shadow-sm ${i % 2 ? 'float-y-slow' : 'float-y'}`}>
                  <span className="flex size-10 items-center justify-center rounded-xl bg-card text-primary shadow-sm">
                    <t.icon className="size-5" aria-hidden="true" />
                  </span>
                  <span className="text-xs font-bold">{t.name}</span>
                  <span className={t.ready ? 'text-xs font-semibold text-success' : 'text-xs text-muted-foreground'}>
                    {t.ready ? 'Available' : 'Coming soon'}
                  </span>
                </div>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  )
}

import { CalendarCheck, FileText, PhoneForwarded, UserRound } from 'lucide-react'
import { Waveform } from '@/components/logo'

const saved = [
  { icon: UserRound, label: 'Caller', value: 'Name and phone noted' },
  { icon: CalendarCheck, label: 'Appointment', value: 'Tomorrow evening' },
  { icon: FileText, label: 'Summary', value: 'Ready for your team' },
  { icon: PhoneForwarded, label: 'Next step', value: 'Team confirms the time' },
]

const capabilities = [
  'Clinics: note appointment requests',
  'Schools and coaching: answer admission questions',
  'Real estate: ask budget, location and timing',
  'Shops and service businesses: note orders and requests',
]

const funnel = [
  { label: 'New', value: 1000 },
  { label: 'Contacted', value: 620 },
  { label: 'Qualified', value: 240 },
  { label: 'Appointment', value: 110 },
  { label: 'Visited', value: 70 },
  { label: 'Won', value: 25 },
]

export function IndustriesSection() {
  const max = funnel[0].value
  return (
    <section id="industries" className="mx-auto max-w-6xl px-4 py-20 md:px-6">
      <div className="grid gap-12 lg:grid-cols-2 lg:items-center">
        <figure className="rounded-3xl border border-border bg-[linear-gradient(150deg,var(--accent),var(--card)_70%)] p-5 shadow-xl shadow-ink/5 md:p-7">
          <div className="flex items-center gap-3">
            <span className="flex size-12 items-center justify-center rounded-2xl bg-primary text-primary-foreground">
              <Waveform animated bars={5} className="h-5" />
            </span>
            <div>
              <p className="font-bold">Call with your AI employee</p>
              <p className="text-xs text-muted-foreground">Clinic reception · Telugu</p>
            </div>
            <span className="ml-auto rounded-full bg-signal/15 px-3 py-1 text-xs font-bold text-success">Completed</span>
          </div>
          <Waveform bars={42} className="my-6 h-14 w-full justify-between text-primary/60" />
          <dl className="grid gap-3 sm:grid-cols-2">
            {saved.map((item) => (
              <div key={item.label} className="flex items-start gap-3 rounded-xl border border-border bg-card p-3">
                <item.icon className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
                <div>
                  <dt className="text-xs text-muted-foreground">{item.label}</dt>
                  <dd className="text-sm font-semibold">{item.value}</dd>
                </div>
              </div>
            ))}
          </dl>
          <figcaption className="mt-4 text-xs text-muted-foreground">Illustrative example · not customer data</figcaption>
        </figure>

        <div className="flex flex-col gap-6">
          <p className="font-mono text-xs uppercase tracking-wider text-primary">For any business that uses the phone</p>
          <h2 className="text-3xl font-semibold tracking-tight text-balance md:text-4xl">
            Ready for the questions your customers ask.
          </h2>
          <ul className="flex flex-col gap-3">
            {capabilities.map((c) => (
              <li key={c} className="flex gap-3 text-sm leading-relaxed">
                <span className="mt-2 size-1.5 shrink-0 rounded-full bg-signal" aria-hidden="true" />
                {c}
              </li>
            ))}
          </ul>
        </div>
      </div>

      <div className="mt-16 rounded-2xl border border-border bg-card p-6 md:p-8">
        <div className="flex flex-col justify-between gap-2 md:flex-row md:items-end">
          <h3 className="text-xl font-semibold">Track your leads by stage</h3>
          <p className="text-xs text-muted-foreground">Illustrative example · not customer data</p>
        </div>
        <ol className="mt-6 grid grid-cols-2 gap-4 md:grid-cols-6">
          {funnel.map((f) => (
            <li key={f.label} className="flex flex-col gap-2">
              <div className="flex h-28 items-end rounded-md bg-muted">
                <div className="w-full rounded-md bg-primary" style={{ height: `${Math.max((f.value / max) * 100, 6)}%` }} />
              </div>
              <p className="font-mono text-lg font-semibold">{f.value.toLocaleString('en-IN')}</p>
              <p className="text-xs text-muted-foreground">{f.label}</p>
            </li>
          ))}
        </ol>
      </div>
    </section>
  )
}

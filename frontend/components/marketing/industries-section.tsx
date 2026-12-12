import Image from 'next/image'

const capabilities = [
  'Clinics: take appointment requests and remind patients',
  'Schools and coaching: answer admission questions and follow up',
  'Real estate: call new enquiries and ask budget, location and timing',
  'Shops and service businesses: note orders and requests when you are busy',
]

const funnel = [
  { label: 'Leads', value: 1000 },
  { label: 'Connected', value: 620 },
  { label: 'Interested', value: 240 },
  { label: 'Appointment', value: 110 },
  { label: 'Visited', value: 70 },
  { label: 'Won', value: 25 },
]

export function IndustriesSection() {
  const max = funnel[0].value
  return (
    <section id="industries" className="mx-auto max-w-6xl px-4 py-20 md:px-6">
      <div className="grid gap-12 lg:grid-cols-2 lg:items-center">
        <div className="relative aspect-[4/3] overflow-hidden rounded-2xl">
          <Image
            src="/images/site-visit.png"
            alt="A staff member walking a couple through a building during a visit"
            fill
            sizes="(min-width: 1024px) 50vw, 100vw"
            className="object-cover"
          />
        </div>
        <div className="flex flex-col gap-6">
          <p className="font-mono text-xs uppercase tracking-wider text-primary">For any business that uses the phone</p>
          <h2 className="text-3xl font-semibold tracking-tight text-balance md:text-4xl">
            Every enquiry called quickly. Every visit tracked to a result.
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
          <h3 className="text-xl font-semibold">See results stage by stage</h3>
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

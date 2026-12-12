import { FileLock2, Gauge, Mic, ShieldCheck, Trash2, UserRoundCheck } from 'lucide-react'

const items = [
  { icon: UserRoundCheck, title: 'Says it is an AI', body: 'Every call starts by saying it is an AI assistant.' },
  { icon: Mic, title: 'Says it is recorded', body: 'Every call starts by saying it is being recorded.' },
  { icon: ShieldCheck, title: 'Consent first', body: 'A lead without consent, or marked Do Not Contact, cannot be called from the app.' },
  { icon: Trash2, title: 'You can delete', body: 'Delete a recording, call or contact. Recordings and transcripts are removed after 90 days.' },
  { icon: Gauge, title: 'Usage limits', body: 'Each business has a daily limit and a limit on calls at the same time.' },
  { icon: FileLock2, title: 'No false promises', body: 'It says your request is noted and your team will confirm it.' },
]

export function TrustSection() {
  return (
    <section id="trust" className="border-y border-border bg-card">
      <div className="mx-auto max-w-6xl px-4 py-20 md:px-6">
        <div className="flex max-w-2xl flex-col gap-4">
          <h2 className="text-3xl font-semibold tracking-tight text-balance md:text-4xl">How it behaves today.</h2>
          <p className="leading-relaxed text-muted-foreground">
            We do not claim any certification.
          </p>
        </div>
        <ul className="mt-10 grid gap-x-10 gap-y-8 sm:grid-cols-2 lg:grid-cols-3">
          {items.map((i) => (
            <li key={i.title} className="flex flex-col gap-2">
              <i.icon className="size-5 text-primary" aria-hidden="true" />
              <h3 className="font-semibold">{i.title}</h3>
              <p className="text-sm leading-relaxed text-muted-foreground">{i.body}</p>
            </li>
          ))}
        </ul>
      </div>
    </section>
  )
}

import { Ban, Clock, FileLock2, ShieldCheck, UserRoundCheck, Wallet } from 'lucide-react'

const items = [
  { icon: UserRoundCheck, title: 'Says it is an AI', body: 'Every call starts by saying it is an AI assistant and that the call is recorded.' },
  { icon: ShieldCheck, title: 'Only with consent', body: 'Outgoing calls go only to people who agreed to be called.' },
  { icon: Clock, title: 'Calling hours', body: 'Calls go out only in allowed hours, with a limit on retries.' },
  { icon: Wallet, title: 'Spend limit', body: 'Calls stop when your balance is zero.' },
  { icon: Ban, title: 'Stops when asked', body: 'A person who says do not call is not called again.' },
  { icon: FileLock2, title: 'No false promises', body: 'It does not say something is booked unless it really is.' },
]

export function TrustSection() {
  return (
    <section id="trust" className="border-y border-border bg-card">
      <div className="mx-auto max-w-6xl px-4 py-20 md:px-6">
        <div className="flex max-w-2xl flex-col gap-4">
          <h2 className="text-3xl font-semibold tracking-tight text-balance md:text-4xl">Rules we build by.</h2>
          <p className="leading-relaxed text-muted-foreground">
            These are the rules for the product we are building. We do not claim any certification.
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

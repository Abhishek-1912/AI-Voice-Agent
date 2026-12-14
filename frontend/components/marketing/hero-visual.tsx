import { CalendarCheck, CheckCircle2, PhoneCall } from 'lucide-react'
import { LiveCallCard } from './live-call-card'

const floating = 'absolute z-10 hidden items-center gap-3 rounded-xl border border-border bg-card px-4 py-3 shadow-xl shadow-ink/10 sm:flex'

/** The sample call, with a soft glow behind it and two small cards floating over its corners. */
export function HeroVisual() {
  return (
    <div className="relative isolate min-w-0 pt-9 pb-16">
      <div aria-hidden="true" className="glow-breathe absolute inset-0 -z-10 rounded-full bg-[radial-gradient(closest-side,var(--glow),transparent)]" />
      <div className="hero-rise">
        <LiveCallCard />
      </div>
      <div className={`${floating} float-y -top-1 -right-3`}>
        <span className="flex size-8 items-center justify-center rounded-lg bg-signal/15 text-success">
          <PhoneCall className="size-4" aria-hidden="true" />
        </span>
        <p className="text-xs">
          <span className="block font-bold">Call answered</span>
          <span className="text-muted-foreground">Example</span>
        </p>
        <CheckCircle2 className="size-4 text-success" aria-hidden="true" />
      </div>
      <div className={`${floating} float-y-slow bottom-0 -left-4`}>
        <span className="flex size-8 items-center justify-center rounded-lg bg-accent text-primary">
          <CalendarCheck className="size-4" aria-hidden="true" />
        </span>
        <p className="text-xs">
          <span className="block font-bold">Appointment noted</span>
          <span className="text-muted-foreground">Team to confirm</span>
        </p>
      </div>
    </div>
  )
}

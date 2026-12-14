import { CalendarCheck, CheckCircle2, PhoneCall } from 'lucide-react'
import { LiveCallCard } from './live-call-card'

const floating = 'absolute z-10 hidden items-center gap-3 rounded-xl border border-border bg-card px-4 py-3 shadow-xl shadow-ink/10 sm:flex'

/** The sample call, with soft moving lines behind it and two small cards floating over its corners. */
export function HeroVisual() {
  return (
    <div className="relative isolate min-w-0 pt-9 pb-16">
      <div aria-hidden="true" className="glow-breathe absolute inset-0 -z-10 rounded-full bg-[radial-gradient(closest-side,#cfe0ff,transparent)]" />
      <svg aria-hidden="true" viewBox="0 0 560 430" fill="none" className="orbit-drift pointer-events-none absolute -inset-[9%] -z-10 size-[118%]">
        <circle cx="280" cy="215" r="200" stroke="#B8D2F8" strokeWidth="1.2" strokeDasharray="4 8" />
        <ellipse cx="280" cy="215" rx="270" ry="105" transform="rotate(-28 280 215)" stroke="#C6DCF9" strokeWidth="1.2" />
        <path d="M20 330L130 260L280 215L420 70L540 110" stroke="#B7D2F6" strokeWidth="1.4" strokeDasharray="4 7" />
        <path d="M40 60L150 140L280 215L420 370L530 385" stroke="#D1E2F8" strokeWidth="1.4" strokeDasharray="4 7" />
        <circle cx="20" cy="330" r="7" fill="#fff" stroke="#60A5FA" strokeWidth="3" />
        <circle cx="540" cy="110" r="7" fill="#fff" stroke="#60A5FA" strokeWidth="3" />
        <circle cx="40" cy="60" r="6" fill="#fff" stroke="#93B7E8" strokeWidth="3" />
        <circle cx="530" cy="385" r="6" fill="#fff" stroke="#0F9F82" strokeWidth="3" />
      </svg>
      <div className="hero-rise">
        <LiveCallCard />
      </div>
      <div className={`${floating} float-y -top-1 -right-3`}>
        <span className="flex size-8 items-center justify-center rounded-lg bg-signal/15 text-[#0f8a72]">
          <PhoneCall className="size-4" aria-hidden="true" />
        </span>
        <p className="text-xs">
          <span className="block font-bold">Call answered</span>
          <span className="text-muted-foreground">Example</span>
        </p>
        <CheckCircle2 className="size-4 text-[#0f8a72]" aria-hidden="true" />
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

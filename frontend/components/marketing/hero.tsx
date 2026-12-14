import { ArrowRight } from 'lucide-react'
import { buttonVariants } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { HeroVisual } from './hero-visual'
import { VoiceRings } from './voice-rings'

export function Hero() {
  return (
    <section className="relative isolate overflow-hidden bg-[radial-gradient(ellipse_at_75%_25%,var(--glow)_0,transparent_45%),linear-gradient(180deg,var(--card),var(--background))]">
      <VoiceRings className="pointer-events-none absolute inset-0 -z-10 size-full" />
      <div className="mx-auto grid max-w-6xl items-center gap-12 px-4 pt-14 pb-20 md:px-6 lg:grid-cols-[1.05fr_1fr] lg:pt-20">
        <div className="flex flex-col gap-7">
          <p className="flex items-center gap-2.5 text-[11px] font-extrabold tracking-[0.14em] text-primary uppercase">
            <span aria-hidden="true" className="size-2 shrink-0 rounded-full bg-primary ring-4 ring-primary/15" />
            Early access · Telugu, Hindi and English · browser calls today
          </p>
          <h1 className="text-4xl leading-[1.08] font-extrabold text-balance md:text-6xl">
            An AI voice assistant for your <span className="text-primary">business calls</span>.
          </h1>
          <p className="max-w-xl text-lg leading-relaxed text-muted-foreground text-pretty">
            Tell UpliftCalls in simple words what to say and ask. Try it in your browser: it answers questions about your
            business, notes appointments and gives you a summary. Phone calls are coming.
          </p>
          <div className="flex flex-col gap-3 sm:flex-row">
            <a href="#demo" className={cn(buttonVariants({ size: 'lg' }), 'h-12 rounded-xl px-6 text-base font-bold shadow-lg shadow-primary/20')}>
              Book a demo
              <ArrowRight data-icon="inline-end" />
            </a>
            <a href="#product" className={cn(buttonVariants({ variant: 'outline', size: 'lg' }), 'h-12 rounded-xl bg-card px-6 text-base font-bold')}>
              How it works
            </a>
          </div>
          <p className="text-xs text-muted-foreground">
            Transcript shown is an illustrative example. Every call says it is an AI and that it is recorded.
          </p>
      </div>
      <HeroVisual />
      </div>
    </section>
  )
}

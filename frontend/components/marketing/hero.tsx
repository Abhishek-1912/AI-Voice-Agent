import { ArrowRight } from 'lucide-react'
import { buttonVariants } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { LiveCallCard } from './live-call-card'

export function Hero() {
  return (
    <section className="mx-auto grid max-w-6xl items-center gap-12 px-4 pt-14 pb-20 md:px-6 lg:grid-cols-[1.1fr_1fr] lg:pt-20">
      <div className="flex flex-col gap-7">
        <p className="w-fit rounded-full border border-border bg-card px-3 py-1 font-mono text-xs text-muted-foreground">
          Early access · Telugu, Hindi and English · for any business
        </p>
        <h1 className="text-4xl font-semibold leading-[1.05] tracking-tight text-balance md:text-6xl">
          An AI caller that answers and makes your <span className="text-primary">business calls</span>.
        </h1>
        <p className="max-w-xl text-lg leading-relaxed text-muted-foreground text-pretty">
          Tell Vaani in simple words what to say and ask. It talks to your customers on the phone, notes what they
          need and gives you a summary of every call. For clinics, schools, shops, real estate and more.
        </p>
        <div className="flex flex-col gap-3 sm:flex-row">
          <a href="#demo" className={cn(buttonVariants({ size: 'lg' }), 'h-11 px-5 text-base')}>
            Book a demo
            <ArrowRight data-icon="inline-end" />
          </a>
          <a href="#product" className={cn(buttonVariants({ variant: 'outline', size: 'lg' }), 'h-11 px-5 text-base')}>
            How it works
          </a>
        </div>
        <p className="text-xs text-muted-foreground">
          Transcript shown is an illustrative example. The AI says it is an AI and that the call is recorded.
        </p>
      </div>
      <LiveCallCard />
    </section>
  )
}

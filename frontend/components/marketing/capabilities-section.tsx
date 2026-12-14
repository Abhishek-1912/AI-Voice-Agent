import { Bot, BookOpen, PhoneCall } from 'lucide-react'
import { Waveform } from '@/components/logo'

const cards = [
  {
    icon: Bot,
    kicker: '01 / Create',
    title: 'AI employees, built around your business.',
    body: 'Give each one a role, a voice, rules and questions to ask. Start from a ready example.',
    tone: 'bg-accent text-primary',
  },
  {
    icon: BookOpen,
    kicker: '02 / Teach',
    title: 'It answers from what you tell it.',
    body: 'Add your hours, prices and answers to common questions. Test it before a customer hears it.',
    tone: 'bg-signal/15 text-success',
  },
  {
    icon: PhoneCall,
    kicker: '03 / Talk',
    title: 'Conversations that end with a next step.',
    body: 'Appointment requests, qualified leads and call-back requests are saved for your team.',
    tone: 'bg-[#fff0e6] text-[#a85f2a] dark:bg-[#3a2a1f] dark:text-[#f3b98a]',
  },
]

export function CapabilitiesSection() {
  return (
    <section id="platform" className="mx-auto max-w-6xl px-4 py-20 md:px-6">
      <div className="flex max-w-2xl flex-col gap-4">
        <p className="text-[11px] font-extrabold tracking-[0.14em] text-primary uppercase">One platform, many jobs</p>
        <h2 className="text-3xl font-extrabold text-balance md:text-4xl">
          Everything your AI employee needs to <span className="text-primary">get to work.</span>
        </h2>
      </div>
      <div className="mt-10 grid gap-4 lg:grid-cols-3">
        {cards.map((c) => (
          <article key={c.title} className="flex flex-col gap-4 rounded-2xl border border-border bg-card p-6 shadow-sm shadow-ink/5">
            <span className={`flex size-11 items-center justify-center rounded-xl ${c.tone}`}>
              <c.icon className="size-5" aria-hidden="true" />
            </span>
            <p className="text-[10px] font-extrabold tracking-[0.14em] text-muted-foreground uppercase">{c.kicker}</p>
            <h3 className="text-xl font-bold">{c.title}</h3>
            <p className="text-sm leading-relaxed text-muted-foreground">{c.body}</p>
            <Waveform bars={7} className="mt-auto h-8 self-center text-primary/40" />
          </article>
        ))}
      </div>
    </section>
  )
}

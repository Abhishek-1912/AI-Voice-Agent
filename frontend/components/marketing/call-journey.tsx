'use client'

import { useEffect, useState } from 'react'
import { Bot, CalendarCheck, Check, FileText, Pause, PhoneCall, Play, UserRoundCheck } from 'lucide-react'
import { Waveform } from '@/components/logo'
import { cn } from '@/lib/utils'

const steps = [
  {
    label: 'The call starts',
    title: 'Your AI employee answers.',
    detail: 'It says it is an AI assistant and that the call is recorded.',
    caller: 'Hello, I want to know about your services.',
    reply: 'Sure, I can help. What are you looking for?',
    icon: PhoneCall,
  },
  {
    label: 'It asks your questions',
    title: 'It listens and asks what you need to know.',
    detail: 'It uses your business details and the notes you gave it.',
    caller: 'We need it for a team of about 20 people.',
    reply: 'Noted. When is a good time for us to explain more?',
    icon: Bot,
  },
  {
    label: 'Appointment noted',
    title: 'The request is written down.',
    detail: 'It says the request is noted. Your team confirms it.',
    caller: 'Tomorrow afternoon works for me.',
    reply: 'I have noted tomorrow afternoon. The team will confirm the time.',
    icon: CalendarCheck,
  },
  {
    label: 'Your team follows up',
    title: 'You get the summary.',
    detail: 'The recording, transcript and summary are saved for your team.',
    caller: 'Great, thank you.',
    reply: 'Thank you for calling. Have a good day.',
    icon: UserRoundCheck,
  },
]

export function CallJourney() {
  const [step, setStep] = useState(0)
  const [playing, setPlaying] = useState(false)
  const last = steps.length - 1
  const current = steps[step]

  useEffect(() => {
    if (!playing) return
    const timer = window.setTimeout(() => {
      if (step >= last) setPlaying(false)
      else setStep(step + 1)
    }, 2600)
    return () => window.clearTimeout(timer)
  }, [playing, step, last])

  return (
    <section id="journey" className="mx-auto max-w-6xl px-4 py-20 md:px-6">
      <div className="flex max-w-2xl flex-col gap-4">
        <p className="text-[11px] font-extrabold tracking-[0.14em] text-primary uppercase">See an AI employee at work</p>
        <h2 className="text-3xl font-extrabold text-balance md:text-4xl">
          One conversation. <span className="text-primary">Work already moving.</span>
        </h2>
        <p className="leading-relaxed text-muted-foreground">A sample conversation, not a live call. Choose a step or play it.</p>
      </div>
      <div className="mt-10 grid overflow-hidden rounded-3xl border border-border bg-card shadow-xl shadow-ink/5 lg:grid-cols-[18rem_1fr]">
        <ol className="flex flex-col gap-1 border-b border-border p-4 lg:border-r lg:border-b-0">
          {steps.map((item, i) => (
            <li key={item.label}>
              <button
                type="button"
                aria-pressed={i === step}
                onClick={() => {
                  setPlaying(false)
                  setStep(i)
                }}
                className={cn('flex w-full items-center gap-3 rounded-xl p-3 text-left text-sm font-semibold', i === step ? 'bg-accent text-primary' : 'hover:bg-muted')}
              >
                <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-background">
                  {i < step ? <Check className="size-4" aria-hidden="true" /> : <item.icon className="size-4" aria-hidden="true" />}
                </span>
                {item.label}
              </button>
            </li>
          ))}
        </ol>
        <div className="flex min-w-0 flex-col gap-6 p-6 md:p-10">
          <div aria-hidden="true" className="flex flex-col items-center gap-4">
            <div className="relative flex size-36 items-center justify-center">
              <span className="orbit-spin absolute inset-x-2 inset-y-1 rounded-full border border-primary/20">
                <span className="absolute top-2 left-4 size-2 rounded-full bg-[#60a5fa] ring-4 ring-accent" />
              </span>
              <span className="orbit-spin-back absolute inset-x-0 inset-y-4 rounded-full border border-signal/30">
                <span className="absolute right-5 bottom-2 size-2 rounded-full bg-signal ring-4 ring-signal/15" />
              </span>
              <span className="core-breathe flex size-16 items-center justify-center rounded-3xl bg-gradient-to-br from-[#1d4ed8] to-[#4388ed] text-white">
                <Bot className="size-8" />
              </span>
            </div>
            <Waveform animated bars={40} className="h-9 text-primary/70" />
          </div>
          <div className="flex flex-col items-center gap-2 text-center">
            <h3 className="text-2xl font-bold">{current.title}</h3>
            <p className="text-sm text-muted-foreground">{current.detail}</p>
          </div>
          <div className="flex flex-col gap-3 text-sm">
            <p className="max-w-[85%] self-end rounded-xl rounded-br-sm bg-signal/15 px-4 py-3">
              <span className="mb-0.5 block text-[11px] font-bold uppercase opacity-60">Caller</span>
              {current.caller}
            </p>
            <p className="max-w-[85%] self-start rounded-xl rounded-bl-sm bg-accent px-4 py-3">
              <span className="mb-0.5 block text-[11px] font-bold uppercase opacity-60">AI employee</span>
              {current.reply}
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-5">
            <p className="flex items-center gap-2 text-xs text-muted-foreground">
              <FileText className="size-4" aria-hidden="true" />
              Step {step + 1} of {steps.length}
            </p>
            <button
              type="button"
              onClick={() => {
                if (!playing && step === last) setStep(0)
                setPlaying(!playing)
              }}
              className="flex items-center gap-2 rounded-xl bg-primary px-4 py-2.5 text-sm font-bold text-primary-foreground"
            >
              {playing ? <Pause className="size-4" aria-hidden="true" /> : <Play className="size-4" aria-hidden="true" />}
              {playing ? 'Pause' : 'Play'}
            </button>
          </div>
        </div>
      </div>
    </section>
  )
}

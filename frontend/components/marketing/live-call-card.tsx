import { CheckCircle2, Database, FileText, PhoneCall, PhoneForwarded } from 'lucide-react'
import { Waveform } from '@/components/logo'

const turns = [
  { who: 'AI', text: 'Namaste, main City Care Clinic ki AI assistant hoon. Yeh call record ho rahi hai.' },
  { who: 'Caller', text: 'Mujhe doctor se milna hai, kal shaam ko.' },
  { who: 'AI', text: 'Theek hai, kal shaam ke liye aapki request note kar loon? Clinic confirm karega.' },
  { who: 'Caller', text: 'Haan, kar dijiye.' },
]

const actions = [
  { icon: Database, label: 'Details saved', detail: 'Doctor visit · tomorrow evening' },
  { icon: FileText, label: 'Summary written', detail: 'Ready for your team' },
  { icon: PhoneForwarded, label: 'Callback noted', detail: 'Clinic to confirm the time' },
]

export function LiveCallCard() {
  return (
    <div className="relative w-full overflow-hidden rounded-2xl border border-border bg-card shadow-2xl shadow-ink/10">
      <div aria-hidden="true" className="flex gap-1.5 border-b border-border px-5 py-3">
        <span className="size-2 rounded-full bg-[#ffb7a8]" />
        <span className="size-2 rounded-full bg-[#f5d18b]" />
        <span className="size-2 rounded-full bg-[#9ddac7]" />
      </div>
      <div className="flex items-center justify-between border-b border-border px-5 py-4">
        <div className="flex items-center gap-3">
          <span className="flex size-9 items-center justify-center rounded-xl bg-accent text-primary">
            <PhoneCall className="size-4" />
          </span>
          <div>
            <p className="text-sm font-medium">Sample conversation</p>
            <p className="font-mono text-xs text-muted-foreground">Hindi · example</p>
          </div>
        </div>
        <span className="flex items-center gap-2 rounded-full bg-muted px-3 py-1 text-xs">
          <span className="size-1.5 rounded-full bg-signal" />
          Example
          <Waveform animated className="h-3 text-primary" bars={4} />
        </span>
      </div>

      <ol className="flex flex-col gap-3 px-5 py-5" aria-label="Sample call transcript">
        {turns.map((t, i) => (
          <li
            key={i}
            className={`rise flex ${t.who === 'AI' ? 'justify-start' : 'justify-end'}`}
            style={{ animationDelay: `${0.3 + i * 0.45}s` }}
          >
            <p
              className={`max-w-[85%] rounded-xl px-3.5 py-2.5 text-sm leading-relaxed ${
                t.who === 'AI' ? 'rounded-bl-sm bg-accent' : 'rounded-br-sm bg-signal/15'
              }`}
            >
              <span className="mb-0.5 block font-mono text-[11px] uppercase tracking-wider opacity-60">{t.who}</span>
              {t.text}
            </p>
          </li>
        ))}
      </ol>

      <div className="border-t border-border bg-background px-5 py-4">
        <p className="mb-3 font-mono text-[11px] uppercase tracking-wider text-muted-foreground">After the call</p>
        <ul className="flex flex-col gap-2">
          {actions.map((a, i) => (
            <li
              key={a.label}
              className="rise flex items-center gap-3 text-sm"
              style={{ animationDelay: `${2.2 + i * 0.35}s` }}
            >
              <a.icon className="size-4 text-primary" aria-hidden="true" />
              <span className="font-mono text-xs">{a.label}</span>
              <span className="truncate text-muted-foreground">{a.detail}</span>
              <CheckCircle2 className="ml-auto size-4 shrink-0 text-[#0f8a72]" aria-label="succeeded" />
            </li>
          ))}
        </ul>
      </div>

      <div className="rise flex items-center justify-between bg-signal px-5 py-3 text-signal-foreground" style={{ animationDelay: '3.4s' }}>
        <span className="text-sm font-semibold">Outcome: Visit requested</span>
        <span className="font-mono text-xs">Team to confirm</span>
      </div>
    </div>
  )
}

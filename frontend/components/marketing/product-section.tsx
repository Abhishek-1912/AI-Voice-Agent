import { FlaskConical, PhoneForwarded, Sparkles } from 'lucide-react'

const steps = [
  {
    icon: Sparkles,
    title: 'Describe',
    body: 'Write what your AI caller should say and ask. Pick a language and voice, or start from a ready example.',
  },
  {
    icon: FlaskConical,
    title: 'Test',
    body: 'Talk to it yourself in the browser and change anything you do not like before a customer hears it.',
  },
  {
    icon: PhoneForwarded,
    title: 'Go live',
    body: 'Connect a phone number, add your customer list and read the summary of every call.',
  },
]

export function ProductSection() {
  return (
    <section id="product" className="border-y border-border bg-card">
      <div className="mx-auto max-w-6xl px-4 py-20 md:px-6">
        <div className="flex max-w-2xl flex-col gap-4">
          <h2 className="text-3xl font-semibold tracking-tight text-balance md:text-4xl">
            Three steps to your AI caller.
          </h2>
          <p className="leading-relaxed text-muted-foreground">
            No coding needed.
          </p>
        </div>
        <ol className="mt-12 grid gap-px overflow-hidden rounded-xl border border-border bg-border md:grid-cols-3">
          {steps.map((s, i) => (
            <li key={s.title} className="flex flex-col gap-4 bg-card p-6">
              <div className="flex items-center justify-between">
                <s.icon className="size-5 text-primary" aria-hidden="true" />
                <span className="font-mono text-xs text-muted-foreground">Step {i + 1}</span>
              </div>
              <h3 className="text-lg font-semibold">{s.title}</h3>
              <p className="text-sm leading-relaxed text-muted-foreground">{s.body}</p>
            </li>
          ))}
        </ol>
      </div>
    </section>
  )
}

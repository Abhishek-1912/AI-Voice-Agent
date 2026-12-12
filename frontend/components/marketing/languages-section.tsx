const languages = [
  { name: 'Telugu', native: 'నమస్కారం' },
  { name: 'Hindi', native: 'नमस्ते' },
  { name: 'English', native: 'Hello' },
]

export function LanguagesSection() {
  return (
    <section id="languages" className="bg-ink text-ink-foreground">
      <div className="mx-auto grid max-w-6xl gap-10 px-4 py-20 md:px-6 lg:grid-cols-[1fr_1.4fr]">
        <div className="flex flex-col gap-4">
          <h2 className="text-3xl font-semibold tracking-tight text-balance md:text-4xl">
            Speaks the way your customers do.
          </h2>
          <p className="leading-relaxed text-ink-foreground/70">
            Telugu, Hindi and English first. If it does not understand, it asks again or notes that your team should call
            back.
          </p>
        </div>
        <ul className="grid grid-cols-2 gap-px overflow-hidden rounded-xl bg-ink-foreground/10 sm:grid-cols-4">
          {languages.map((l) => (
            <li key={l.name} className="flex flex-col gap-1 bg-ink p-4">
              <span className="text-lg">
                {l.native}
              </span>
              <span className="font-mono text-xs text-ink-foreground/60">{l.name}</span>
            </li>
          ))}
          <li className="flex items-center bg-signal p-4 text-sm font-medium text-signal-foreground">More later</li>
        </ul>
      </div>
    </section>
  )
}

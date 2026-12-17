import type { ReactNode } from 'react'
import { SiteFooter } from './site-footer'
import { SiteHeader } from './site-header'

export type LegalSection = { heading: string; body: ReactNode }

export function LegalPage({ title, sections }: { title: string; sections: LegalSection[] }) {
  return (
    <>
      <SiteHeader />
      <main className="mx-auto flex max-w-3xl flex-col gap-8 px-4 py-16 md:px-6">
        <h1 className="text-4xl font-semibold tracking-tight">{title}</h1>
        <p role="note" className="rounded-lg border border-border bg-muted p-4 text-sm">
          Draft. Not yet reviewed by a lawyer. The full company details and street address are still to be added.
        </p>
        {sections.map((s) => (
          <section key={s.heading} className="flex flex-col gap-2">
            <h2 className="text-lg font-semibold">{s.heading}</h2>
            <p className="leading-relaxed text-muted-foreground">{s.body}</p>
          </section>
        ))}
      </main>
      <SiteFooter />
    </>
  )
}

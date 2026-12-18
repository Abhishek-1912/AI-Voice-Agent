import type { ReactNode } from 'react'

// The body of the "page not found" and "something went wrong" screens.
export function MessageScreen({ title, text, children }: { title: string; text: string; children: ReactNode }) {
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-4 px-4 py-20 text-center">
      <h1 className="text-3xl font-bold">{title}</h1>
      <p className="max-w-md text-sm leading-relaxed text-muted-foreground">{text}</p>
      <div className="flex flex-wrap justify-center gap-2">{children}</div>
    </div>
  )
}

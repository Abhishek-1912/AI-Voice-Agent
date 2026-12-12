import { cn } from '@/lib/utils'

export function PageHeader({
  title,
  description,
  actions,
}: {
  title: string
  description?: string
  actions?: React.ReactNode
}) {
  return (
    <header className="flex flex-col justify-between gap-4 border-b border-border pb-6 md:flex-row md:items-end">
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
        {description && <p className="text-sm leading-relaxed text-muted-foreground">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </header>
  )
}

type Tone = 'primary' | 'signal' | 'muted' | 'danger' | 'ink'

const tones: Record<Tone, string> = {
  primary: 'bg-primary/10 text-primary',
  signal: 'bg-signal/20 text-signal-foreground',
  muted: 'bg-muted text-muted-foreground',
  danger: 'bg-destructive/10 text-destructive',
  ink: 'bg-ink text-ink-foreground',
}

export function Badge({ tone = 'muted', children, className }: { tone?: Tone; children: React.ReactNode; className?: string }) {
  return (
    <span className={cn('inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium', tones[tone], className)}>
      {children}
    </span>
  )
}

export function Panel({ title, action, children, className }: { title?: string; action?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <section className={cn('rounded-xl border border-border bg-card', className)}>
      {title && (
        <div className="flex items-center justify-between border-b border-border px-5 py-3.5">
          <h2 className="text-sm font-semibold">{title}</h2>
          {action}
        </div>
      )}
      {children}
    </section>
  )
}

export function statusTone(status: string): Tone {
  if (['Completed', 'Published', 'Running', 'Verified', 'Won', 'Appointment Booked'].includes(status)) return 'primary'
  if (['Transferred', 'Paused', 'Scheduled', 'Qualified', 'Visited'].includes(status)) return 'signal'
  if (['Failed', 'Revoked', 'Missing', 'Do Not Contact', 'Lost'].includes(status)) return 'danger'
  return 'muted'
}

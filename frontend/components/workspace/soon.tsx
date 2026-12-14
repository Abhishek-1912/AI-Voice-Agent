import { Badge } from '@/components/workspace/primitives'

/** A card for something that is planned, so it is never taken for a working feature. */
export function SoonCard({ icon: Icon, title, body }: { icon: React.ElementType; title: string; body: string }) {
  return (
    <article className="flex flex-col gap-3 rounded-2xl border border-dashed border-border bg-card p-5">
      <div className="flex items-center justify-between">
        <span className="flex size-10 items-center justify-center rounded-xl bg-muted text-muted-foreground">
          <Icon className="size-5" aria-hidden="true" />
        </span>
        <Badge>Coming soon</Badge>
      </div>
      <h3 className="font-bold">{title}</h3>
      <p className="text-sm leading-relaxed text-muted-foreground">{body}</p>
    </article>
  )
}

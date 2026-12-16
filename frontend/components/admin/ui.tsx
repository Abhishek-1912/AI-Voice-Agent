import { ActionForm } from '@/components/workspace/action-form'
import { Badge, Panel } from '@/components/workspace/primitives'
import { Button } from '@/components/ui/button'
import { cancelPayment } from '@/app/actions/admin'
import type { paymentList } from '@/lib/admin'
import { rupees } from '@/lib/money'
import { kindNames, type historyOf } from '@/lib/wallet'

export function Numbers({ items }: { items: [string, string | number][] }) {
  return (
    <dl className="grid grid-cols-2 gap-3 md:grid-cols-4">
      {items.map(([label, value]) => (
        <div key={label} className="rounded-2xl border border-border bg-card p-4">
          <dt className="text-xs text-muted-foreground">{label}</dt>
          <dd className="mt-1 text-2xl font-bold">{value}</dd>
        </div>
      ))}
    </dl>
  )
}

export function BusinessStatus({ blocked, deleting }: { blocked: boolean; deleting: boolean }) {
  if (deleting) return <Badge tone="signal">Being deleted</Badge>
  return blocked ? <Badge tone="danger">Suspended</Badge> : <Badge tone="primary">Active</Badge>
}

export function Payments({ rows }: { rows: Awaited<ReturnType<typeof paymentList>> }) {
  return (
    <Panel title="Payments">
      {rows.length === 0 && <p className="p-10 text-center text-sm text-muted-foreground">No payments recorded yet.</p>}
      <ul className="divide-y divide-border">
        {rows.map((p) => (
          <li key={p.id} className="flex flex-wrap items-center gap-3 px-5 py-3 text-sm">
            <span className="w-28 text-muted-foreground">{p.paidOn}</span>
            <strong className={p.cancelled ? 'w-28 line-through' : 'w-28'}>{rupees(p.paise)}</strong>
            <span className="min-w-0 flex-1">
              {p.business ?? `Deleted business ${p.workspaceId}`}
              <span className="ml-2 text-muted-foreground">
                {p.test && 'TEST MODE · '}
                {p.method.toUpperCase()}
                {p.reference && ` · ${p.reference}`}
              </span>
            </span>
            {p.cancelled ? (
              <Badge>Cancelled</Badge>
            ) : (
              <ActionForm action={cancelPayment} className="flex items-center gap-2">
                <input type="hidden" name="payment" value={p.id} />
                <input name="reason" required maxLength={200} placeholder="Why" aria-label="Why" className="h-8 w-32 rounded-lg border border-input bg-card px-2" />
                <Button type="submit" variant="ghost" size="sm">
                  Cancel payment
                </Button>
              </ActionForm>
            )}
          </li>
        ))}
      </ul>
    </Panel>
  )
}

export function WalletHistory({ rows }: { rows: Awaited<ReturnType<typeof historyOf>> }) {
  return (
    <Panel title="Wallet history">
      {rows.length === 0 && <p className="p-10 text-center text-sm text-muted-foreground">Nothing yet.</p>}
      <ul className="divide-y divide-border">
        {rows.map((r) => (
          <li key={r.id} className="flex flex-wrap items-center gap-3 px-5 py-3 text-sm">
            <span className="w-28 text-muted-foreground">{r.at.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' })}</span>
            <strong className={r.paise < 0 ? 'w-28' : 'w-28 text-primary'}>{r.paise < 0 ? `−${rupees(-r.paise)}` : `+${rupees(r.paise)}`}</strong>
            <span className="min-w-0 flex-1">
              {kindNames[r.kind] ?? r.kind}
              {r.note && <span className="ml-2 text-muted-foreground">{r.note}</span>}
            </span>
          </li>
        ))}
      </ul>
    </Panel>
  )
}

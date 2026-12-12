'use client'

import { useState } from 'react'
import { Pause, Play, ShieldCheck } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Badge, Panel, statusTone } from '@/components/workspace/primitives'
import { campaigns as initial, formatINR, type Campaign } from '@/lib/demo-data'

export function CampaignBoard() {
  const [items, setItems] = useState<Campaign[]>(initial)

  const toggle = (id: string) =>
    setItems((list) =>
      list.map((c) =>
        c.id === id ? { ...c, status: c.status === 'Running' ? 'Paused' : 'Running' } : c,
      ),
    )

  return (
    <div className="flex flex-col gap-4">
      {items.map((c) => {
        const stats = [
          ['Contacts', c.contacts],
          ['Eligible', c.eligible],
          ['Dialled', c.dialled],
          ['Connected', c.connected],
          ['Qualified', c.qualified],
          ['Booked', c.booked],
        ] as const
        const blocked = c.contacts - c.eligible
        return (
          <Panel key={c.id}>
            <div className="flex flex-col gap-4 p-5 md:flex-row md:items-start md:justify-between">
              <div className="flex flex-col gap-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="font-semibold">{c.name}</h2>
                  <Badge tone={statusTone(c.status)}>{c.status}</Badge>
                  <Badge>{c.purpose}</Badge>
                </div>
                <p className="font-mono text-xs text-muted-foreground">
                  {c.id} · {c.agent} · {c.window} · {c.retry}
                </p>
              </div>
              {c.status !== 'Completed' && c.status !== 'Scheduled' && (
                <Button variant={c.status === 'Running' ? 'outline' : 'default'} size="lg" onClick={() => toggle(c.id)}>
                  {c.status === 'Running' ? <Pause data-icon="inline-start" /> : <Play data-icon="inline-start" />}
                  {c.status === 'Running' ? 'Pause' : 'Resume'}
                </Button>
              )}
            </div>
            <dl className="grid grid-cols-3 gap-px border-y border-border bg-border md:grid-cols-6">
              {stats.map(([label, value]) => (
                <div key={label} className="bg-card px-5 py-3">
                  <dt className="text-xs text-muted-foreground">{label}</dt>
                  <dd className="font-mono text-lg font-semibold">{value.toLocaleString('en-IN')}</dd>
                </div>
              ))}
            </dl>
            <div className="flex flex-col gap-3 p-5 md:flex-row md:items-center md:justify-between">
              <p className="flex items-center gap-2 text-sm text-muted-foreground">
                <ShieldCheck className="size-4 text-primary" aria-hidden="true" />
                {blocked > 0
                  ? `${blocked} contacts excluded pre-launch (duplicates, invalid, no consent or suppressed).`
                  : 'All contacts passed consent and suppression checks.'}
              </p>
              <div className="flex min-w-56 flex-col gap-1">
                <div className="flex justify-between font-mono text-xs">
                  <span>{formatINR(c.spend)}</span>
                  <span className="text-muted-foreground">cap {formatINR(c.spendCap)}</span>
                </div>
                <div className="h-1.5 overflow-hidden rounded-full bg-muted">
                  <div className="h-full bg-signal" style={{ width: `${(c.spend / c.spendCap) * 100}%` }} />
                </div>
              </div>
            </div>
          </Panel>
        )
      })}
    </div>
  )
}

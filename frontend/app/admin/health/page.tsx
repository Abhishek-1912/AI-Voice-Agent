import { connection } from 'next/server'
import { Badge, PageHeader, Panel } from '@/components/workspace/primitives'
import { requireProductOwner } from '@/lib/product-owner'
import { systemHealth } from '@/lib/system-health'

const jobs = { kind: { stt: 'Speech to text', llm: 'AI model', tts: 'Voice', telephony: 'Phone company' } as Record<string, string> }

function Row({ name, ok, note }: { name: string; ok: boolean; note: string }) {
  return (
    <li className="flex flex-wrap items-center gap-3 px-5 py-3 text-sm">
      <span className="w-44 font-medium">{name}</span>
      <span className="min-w-0 flex-1 text-muted-foreground">{note}</span>
      <Badge tone={ok ? 'primary' : 'danger'}>{ok ? 'OK' : 'Problem'}</Badge>
    </li>
  )
}

export default async function HealthPage() {
  await connection()
  await requireProductOwner()
  const { database, jobs: queue, stalled, ready, providers } = await systemHealth()
  const counts = queue.byStatus.map((s) => `${s.n} ${s.status}`).join(', ') || 'none'

  return (
    <>
      <PageHeader title="System health" description="As it is now. Reload to check again." />
      <Panel title="Parts">
        <ul className="divide-y divide-border">
          <Row name="Database" ok note={`Latest change applied: ${database.migration}`} />
          <Row
            name="Voice service"
            ok={ready?.status === 'ok'}
            note={!ready ? 'Cannot be reached' : ready.status === 'ok' ? `${ready.activeCalls} of ${ready.maxCalls} calls running · ${ready.workers} worker(s) · ${ready.unreportedCalls} waiting to report` : 'Not ready'}
          />
          <Row name="Redis" ok={ready?.redis === 'ok'} note={ready?.redis ? `Live call state: ${ready.redis}` : 'Not known'} />
          <Row name="Background jobs" ok={!stalled} note={`${counts}${stalled ? ` · oldest waiting ${queue.oldestWaiting} seconds` : ''}`} />
          <Row name="Webhooks" ok={database.failing === 0} note={`${database.hooks} waiting to be sent · ${database.failing} business(es) whose last send failed`} />
        </ul>
      </Panel>
      <Panel title="Providers">
        {!providers && <p className="p-10 text-center text-sm text-muted-foreground">The voice service did not answer.</p>}
        <ul className="divide-y divide-border">
          {providers?.map((p) => (
            <li key={p.kind} className="flex flex-wrap items-center gap-3 px-5 py-3 text-sm">
              <span className="w-44 font-medium">{jobs.kind[p.kind] ?? p.kind}</span>
              <span className="min-w-0 flex-1 text-muted-foreground">{p.name ? `${p.name} ${p.model}` : 'None chosen'}</span>
              <Badge tone={p.configured ? 'primary' : 'danger'}>{p.configured ? 'Key set' : 'Not set'}</Badge>
            </li>
          ))}
        </ul>
      </Panel>
    </>
  )
}

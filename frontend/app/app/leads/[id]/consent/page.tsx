import Link from 'next/link'
import { notFound } from 'next/navigation'
import { connection } from 'next/server'
import { ConsentForm } from '@/components/workspace/consent-form'
import { Badge, PageHeader, Panel, statusTone } from '@/components/workspace/primitives'
import { SameBusiness } from '@/components/workspace/same-business'
import { history } from '@/lib/consent'
import { methods } from '@/lib/consent-rules'
import { pool } from '@/lib/db'
import { requireWorkspace } from '@/lib/workspace'

const sources: Record<string, string> = { lead_form: 'Added by hand', csv_import: 'Uploaded list', webhook: 'Website form', consent_screen: 'This page' }
const when = new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' })

export default async function ConsentPage({ params }: { params: Promise<{ id: string }> }) {
  await connection()
  const { id: org } = await requireWorkspace()
  const leadId = Number((await params).id)
  if (!Number.isInteger(leadId) || leadId <= 0) notFound()
  const { rows } = await pool.query<{ name: string; phone: string; consent: string }>(
    'select name, phone, consent from leads where id = $1 and workspace_id = $2',
    [leadId, org],
  )
  const lead = rows[0]
  if (!lead) notFound()
  const records = await history(pool, org, leadId)

  return (
    <>
      <SameBusiness id={org} />
      <PageHeader
        title={`Consent: ${lead.name}`}
        description={lead.phone}
        actions={
          <Link href="/app/leads" className="text-sm text-primary hover:underline">
            Back to leads
          </Link>
        }
      />
      <p className="flex items-center gap-2 text-sm">
        Now: <Badge tone={statusTone(lead.consent)}>{lead.consent}</Badge>
      </p>
      <Panel title="History">
        {records.length === 0 ? (
          <p className="p-5 text-sm text-muted-foreground">
            {lead.consent === 'Verified' ? 'This lead was marked Verified before proof was kept. Record what you have.' : 'Nothing recorded yet.'}
          </p>
        ) : (
          <ul className="divide-y divide-border">
            {records.map((r) => (
              <li key={r.id} className="flex flex-col gap-1 p-5 text-sm">
                <span className="font-medium">
                  {r.status === 'granted' ? 'Agreed' : 'Withdrew'} on {r.obtainedOn} · {methods[r.method]}
                </span>
                {r.wording && <span>“{r.wording}”</span>}
                <span className="text-xs text-muted-foreground">
                  Recorded {when.format(r.recordedAt)} · {sources[r.source] ?? r.source}
                  {r.who ? ` · by ${r.who}` : ''}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Panel>
      <ConsentForm org={org} leadId={leadId} />
    </>
  )
}

import { connection } from 'next/server'
import { CallingRulesForm } from '@/components/workspace/calling-rules-form'
import { PageHeader, Panel } from '@/components/workspace/primitives'
import { SameBusiness } from '@/components/workspace/same-business'
import { AddSuppressionForm, RemoveSuppressionForm } from '@/components/workspace/suppression-forms'
import { pool } from '@/lib/db'
import { settingsFor } from '@/lib/outbound'
import { can } from '@/lib/permissions'
import { list } from '@/lib/suppression'
import { requireWorkspace } from '@/lib/workspace'

const sources: Record<string, string> = {
  added_by_hand: 'Added by hand',
  lead_stage: 'Lead marked Do Not Contact',
  consent_withdrawn: 'Consent withdrawn',
  upgrade: 'Already marked before this list existed',
}
const when = new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium' })

export default async function DoNotCallPage() {
  await connection()
  const { id: org, role } = await requireWorkspace()
  const numbers = await list(pool, org)
  const rules = await settingsFor(pool, org)
  return (
    <>
      <SameBusiness id={org} />
      <PageHeader title="Do Not Call" description="Numbers your AI employees will never call, even if the lead is deleted and added again." />
      <Panel title="Calling rules (TEST MODE)">
        <CallingRulesForm org={org} rules={rules} canEdit={can(role, 'business.edit')} />
      </Panel>
      <Panel title="Add a number">
        <AddSuppressionForm org={org} />
      </Panel>
      <Panel title={`On the list (${numbers.length})`}>
        {numbers.length === 0 ? (
          <p className="p-5 text-sm text-muted-foreground">No numbers yet.</p>
        ) : (
          <ul className="divide-y divide-border">
            {numbers.map((n) => (
              <li key={n.id} className="flex flex-wrap items-center gap-3 px-5 py-3 text-sm">
                <span className="w-40 font-mono">+{n.phone}</span>
                <span className="flex-1 text-muted-foreground">
                  {sources[n.source] ?? n.source} · {when.format(n.addedAt)}
                  {n.who ? ` · by ${n.who}` : ''}
                  {n.reason ? ` · “${n.reason}”` : ''}
                </span>
                {can(role, 'suppression.remove') && <RemoveSuppressionForm org={org} id={n.id} />}
              </li>
            ))}
          </ul>
        )}
      </Panel>
    </>
  )
}

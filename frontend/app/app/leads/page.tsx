import { connection } from 'next/server'
import { LeadsTable } from '@/components/workspace/leads-table'
import { PageHeader } from '@/components/workspace/primitives'
import { WebhookLink } from '@/components/workspace/webhook-link'
import { getLeads } from '@/lib/db/queries'
import { can } from '@/lib/permissions'
import { requireWorkspace } from '@/lib/workspace'
import { SameBusiness } from '@/components/workspace/same-business'

export default async function LeadsPage() {
  await connection()
  const { role, id: org, name } = await requireWorkspace()
  const leads = await getLeads()
  return (
    <>
      <SameBusiness id={org} />
      <PageHeader
        title="Leads"
        description="Your contacts, with their stage and consent."
      />
      <LeadsTable org={org} business={name} leads={leads} canImport={can(role, 'leads.import')} canDelete={can(role, 'data.delete')} />
      {can(role, 'webhook.view') && <WebhookLink />}
    </>
  )
}

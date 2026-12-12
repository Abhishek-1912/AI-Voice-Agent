import { connection } from 'next/server'
import { LeadsTable } from '@/components/workspace/leads-table'
import { PageHeader } from '@/components/workspace/primitives'
import { WebhookLink } from '@/components/workspace/webhook-link'
import { getLeads } from '@/lib/db/queries'

export default async function LeadsPage() {
  await connection()
  const leads = await getLeads()
  return (
    <>
      <PageHeader
        title="Leads"
        description="One timeline per customer — calls, messages, appointments, consent and ownership."
      />
      <LeadsTable leads={leads} />
      <WebhookLink />
    </>
  )
}

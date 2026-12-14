import { connection } from 'next/server'
import { PageHeader, Panel } from '@/components/workspace/primitives'
import { minutes, usageByCaller, usageByMonth } from '@/lib/usage'
import { can } from '@/lib/permissions'
import { requireWorkspace } from '@/lib/workspace'
import { SameBusiness } from '@/components/workspace/same-business'

const monthName = (month: string) =>
  new Date(`${month}-01T00:00:00Z`).toLocaleString('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' })

export default async function BillingPage() {
  await connection()
  const workspace = await requireWorkspace()
  if (!can(workspace.role, 'billing.view'))
    return <p className="text-sm text-muted-foreground">Only an owner or admin can see usage.</p>
  const [months, callers] = await Promise.all([usageByMonth(workspace.id), usageByCaller(workspace.id)])
  const current = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }).slice(0, 7)
  const now = months.find((m) => m.month === current) ?? { calls: 0, seconds: 0 }

  const rows = (list: { label: string; calls: number; seconds: number }[]) =>
    list.length === 0 ? (
      <p className="p-5 text-sm text-muted-foreground">No calls yet.</p>
    ) : (
      <ul className="divide-y divide-border">
        {list.map((r) => (
          <li key={r.label} className="flex justify-between gap-4 px-5 py-3 text-sm">
            <span>{r.label}</span>
            <span className="text-muted-foreground">
              {r.calls} calls · {minutes(r.seconds)} min
            </span>
          </li>
        ))}
      </ul>
    )

  return (
    <>
      <SameBusiness id={workspace.id} />
      <PageHeader title="Billing" description="Minutes your AI employees used. Online payment is not built yet." />
      <Panel title={`This month: ${monthName(current)}`}>
        <p className="px-5 pt-5 text-4xl font-semibold">{minutes(now.seconds)} min</p>
        <p className="px-5 pb-5 text-sm text-muted-foreground">
          {now.calls} calls. Test calls in the browser are counted too.
        </p>
      </Panel>
      <Panel title="This month by AI employee">{rows(callers.map((c) => ({ label: c.agent, ...c })))}</Panel>
      <Panel title="By month">{rows(months.map((m) => ({ label: monthName(m.month), ...m })))}</Panel>
    </>
  )
}

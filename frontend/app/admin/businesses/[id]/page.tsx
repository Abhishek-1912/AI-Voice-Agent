import { notFound } from 'next/navigation'
import { connection } from 'next/server'
import { setBlocked, setPlan } from '@/app/actions/admin'
import { BusinessStatus, Numbers, Payments } from '@/components/admin/ui'
import { Button } from '@/components/ui/button'
import { ActionForm } from '@/components/workspace/action-form'
import { SelectField } from '@/components/workspace/form-fields'
import { PageHeader, Panel } from '@/components/workspace/primitives'
import { oneBusiness, paymentList } from '@/lib/admin'
import { PLANS } from '@/lib/limits'
import { rupees } from '@/lib/money'
import { requireProductOwner } from '@/lib/product-owner'
import { minutes } from '@/lib/usage'

export default async function BusinessPage({ params }: { params: Promise<{ id: string }> }) {
  await connection()
  await requireProductOwner()
  const id = Number((await params).id)
  const business = Number.isInteger(id) && id > 0 && id <= 2_147_483_647 ? await oneBusiness(id) : undefined
  if (!business) notFound()

  return (
    <>
      <PageHeader
        title={business.name}
        description={`${business.email ?? 'No owner'} · joined ${business.joined}`}
        actions={<BusinessStatus blocked={business.blocked} deleting={business.deleting} />}
      />
      <Numbers
        items={[
          ['Minutes this month', minutes(business.seconds)],
          ['Calls this month', business.calls],
          ['Calls saved', business.allCalls],
          ['Paid so far', rupees(business.paise)],
          ['Team members', business.members],
          ['AI employees', business.agents],
          ['Leads', business.leads],
          ['Appointments', business.appointments],
        ]}
      />
      <div className="grid gap-4 md:grid-cols-2">
        <Panel title="Plan">
          <ActionForm action={setPlan} className="flex flex-wrap items-end gap-3 p-5">
            <input type="hidden" name="business" value={business.id} />
            <SelectField key={business.plan} label="Plan" name="plan" options={Object.keys(PLANS)} defaultValue={business.plan} className="w-48" />
            <Button type="submit" size="lg">Save plan</Button>
          </ActionForm>
        </Panel>
        <Panel title="Calls">
          <ActionForm action={setBlocked} className="flex flex-col items-start gap-3 p-5">
            <input type="hidden" name="business" value={business.id} />
            <input type="hidden" name="blocked" value={business.blocked ? 'no' : 'yes'} />
            <p className="text-sm text-muted-foreground">
              {business.blocked
                ? 'This business cannot start new calls. Its people can still sign in and see their data.'
                : 'Blocking stops new calls. Its people can still sign in and see their data.'}
            </p>
            <Button type="submit" size="lg" variant={business.blocked ? 'default' : 'destructive'}>
              {business.blocked ? 'Unblock this business' : 'Block this business'}
            </Button>
          </ActionForm>
        </Panel>
      </div>
      <Payments rows={await paymentList(business.id)} />
    </>
  )
}

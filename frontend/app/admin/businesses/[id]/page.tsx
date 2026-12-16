import { notFound } from 'next/navigation'
import { connection } from 'next/server'
import { giveCredit, setBlocked, setPlan, setPrice } from '@/app/actions/admin'
import { BusinessStatus, Numbers, Payments, WalletHistory } from '@/components/admin/ui'
import { Button } from '@/components/ui/button'
import { ActionForm } from '@/components/workspace/action-form'
import { Field, SelectField } from '@/components/workspace/form-fields'
import { PageHeader, Panel } from '@/components/workspace/primitives'
import { oneBusiness, paymentList } from '@/lib/admin'
import { PLANS } from '@/lib/limits'
import { rupees } from '@/lib/money'
import { historyOf, priceFor } from '@/lib/wallet'
import { requireProductOwner } from '@/lib/product-owner'
import { minutes } from '@/lib/usage'

export default async function BusinessPage({ params }: { params: Promise<{ id: string }> }) {
  await connection()
  await requireProductOwner()
  const id = Number((await params).id)
  const business = Number.isInteger(id) && id > 0 && id <= 2_147_483_647 ? await oneBusiness(id) : undefined
  if (!business) notFound()
  const standard = await priceFor(null)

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
          ['Wallet balance', rupees(business.balance)],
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
            <Field label="Why" name="reason" required maxLength={200} className="w-56" />
            <Button type="submit" size="lg">Save plan</Button>
          </ActionForm>
        </Panel>
        <Panel title="Calls">
          {business.blocked && business.blockedReason && <p className="px-5 pt-4 text-sm">Suspended because: {business.blockedReason}</p>}
          <ActionForm action={setBlocked} className="flex flex-col items-start gap-3 p-5">
            <input type="hidden" name="business" value={business.id} />
            <input type="hidden" name="blocked" value={business.blocked ? 'no' : 'yes'} />
            <p className="text-sm text-muted-foreground">
              {business.blocked
                ? 'This business cannot make calls, run text tests, send messages to other systems or invite people.'
                : 'Suspending stops calls, text tests, emails and invitations. Its people can still sign in and export their data.'}
            </p>
            <Field label="Why" name="reason" required maxLength={200} className="w-72" />
            <Button type="submit" size="lg" variant={business.blocked ? 'default' : 'destructive'}>
              {business.blocked ? 'Reactivate this business' : 'Suspend this business'}
            </Button>
          </ActionForm>
        </Panel>
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        <Panel title="Give free credit">
          <ActionForm action={giveCredit} clearWhenSaved className="flex flex-wrap items-end gap-3 p-5">
            <input type="hidden" name="business" value={business.id} />
            <Field label="Amount in rupees" name="amount" inputMode="decimal" required placeholder="50" className="w-40" />
            <Field label="Why" name="reason" required maxLength={200} className="w-56" />
            <Button type="submit" size="lg">Give free credit</Button>
          </ActionForm>
        </Panel>
        <Panel title="Price of a minute">
          <ActionForm action={setPrice} className="flex flex-wrap items-end gap-3 p-5">
            <input type="hidden" name="business" value={business.id} />
            <Field
              key={business.price}
              label={`Rupees. Empty = standard (${rupees(standard)})`}
              name="price"
              inputMode="decimal"
              defaultValue={business.price === null ? '' : String(business.price / 100)}
              className="w-56"
            />
            <Field label="Why" name="reason" required maxLength={200} className="w-56" />
            <Button type="submit" size="lg">Save price</Button>
          </ActionForm>
        </Panel>
      </div>
      <WalletHistory rows={await historyOf(business.id, 30)} />
      <Payments rows={await paymentList(business.id)} />
    </>
  )
}

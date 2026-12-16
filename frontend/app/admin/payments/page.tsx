import { connection } from 'next/server'
import { recordPayment } from '@/app/actions/admin'
import { Payments } from '@/components/admin/ui'
import { Button } from '@/components/ui/button'
import { ActionForm } from '@/components/workspace/action-form'
import { Field, SelectField } from '@/components/workspace/form-fields'
import { PageHeader, Panel } from '@/components/workspace/primitives'
import { businessOptions, paymentList } from '@/lib/admin'
import { paymentMethods } from '@/lib/money'
import { requireProductOwner } from '@/lib/product-owner'

const control = 'h-10 w-full rounded-lg border border-input bg-card px-3 text-sm'

export default async function PaymentsPage() {
  await connection()
  await requireProductOwner()
  const businesses = await businessOptions()
  const rows = await paymentList()
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })

  return (
    <>
      <PageHeader
        title="Payments"
        description="Money you received. Type it in here for now; a payment gateway will add entries by itself later."
      />
      <Panel title="Record a payment">
        <ActionForm action={recordPayment} clearWhenSaved className="grid gap-3 p-5 md:grid-cols-3">
          <label className="flex flex-col gap-1.5 text-sm">
            <span className="text-muted-foreground">Business</span>
            <select name="business" className={control}>
              {businesses.map((b) => (
                <option key={b.id} value={b.id}>{b.name}</option>
              ))}
            </select>
          </label>
          <Field label="Amount in rupees" name="amount" inputMode="decimal" required placeholder="1500" />
          <Field label="Date received" name="paidOn" type="date" required defaultValue={today} max={today} />
          <SelectField label="Paid by" name="method" options={paymentMethods} />
          <Field label="Reference (optional)" name="reference" maxLength={80} placeholder="UPI or bank number" />
          <Button type="submit" size="lg" className="self-end" disabled={businesses.length === 0}>
            Save payment
          </Button>
        </ActionForm>
      </Panel>
      <Payments rows={rows} />
    </>
  )
}

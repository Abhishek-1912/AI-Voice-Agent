import Link from 'next/link'
import { connection } from 'next/server'
import { recordPayment } from '@/app/actions/admin'
import { Payments } from '@/components/admin/ui'
import { Button } from '@/components/ui/button'
import { ActionForm } from '@/components/workspace/action-form'
import { Field, SelectField } from '@/components/workspace/form-fields'
import { PageHeader, Panel } from '@/components/workspace/primitives'
import { businessOptions, paymentList, recentTopUps, walletBalances } from '@/lib/admin'
import { paymentMethods } from '@/lib/money'
import { rupees } from '@/lib/money'
import { kindNames } from '@/lib/wallet'
import { requireProductOwner } from '@/lib/product-owner'

const control = 'h-10 w-full rounded-lg border border-input bg-card px-3 text-sm'

export default async function PaymentsPage() {
  await connection()
  await requireProductOwner()
  const businesses = await businessOptions()
  const balances = await walletBalances()
  const topUps = await recentTopUps()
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
      <Panel title="Wallet balances">
        <ul className="max-h-96 divide-y divide-border overflow-y-auto">
          {balances.map((b) => (
            <li key={b.id} className="flex justify-between gap-4 px-5 py-3 text-sm">
              <Link href={`/admin/businesses/${b.id}`} className="text-primary hover:underline">{b.name}</Link>
              <strong className={b.paise <= 0 ? 'text-destructive' : ''}>{b.paise < 0 ? `−${rupees(-b.paise)}` : rupees(b.paise)}</strong>
            </li>
          ))}
        </ul>
      </Panel>
      <Panel title="Money added lately">
        <ul className="max-h-96 divide-y divide-border overflow-y-auto">
          {topUps.map((r) => (
            <li key={r.id} className="flex flex-wrap gap-3 px-5 py-3 text-sm">
              <span className="w-36 text-muted-foreground">{r.at}</span>
              <strong className="w-24">{rupees(r.paise)}</strong>
              <span>{r.business ?? 'Deleted business'} · {kindNames[r.kind] ?? r.kind}</span>
            </li>
          ))}
        </ul>
      </Panel>
    </>
  )
}

import { connection } from 'next/server'
import { changeNumber, giveNumber } from '@/app/actions/admin'
import { Button } from '@/components/ui/button'
import { ActionForm } from '@/components/workspace/action-form'
import { Field } from '@/components/workspace/form-fields'
import { Badge, PageHeader, Panel } from '@/components/workspace/primitives'
import { businessOptions } from '@/lib/admin'
import { formatNumber } from '@/lib/phone-number'
import { allNumbers, statusNames } from '@/lib/phone-numbers'
import { requireProductOwner } from '@/lib/product-owner'

const control = 'h-10 w-full rounded-lg border border-input bg-card px-3 text-sm'

function Move({ id, move, label }: { id: number; move: string; label: string }) {
  return (
    <ActionForm action={changeNumber}>
      <input type="hidden" name="number" value={id} />
      <input type="hidden" name="move" value={move} />
      <Button type="submit" variant="outline" size="sm">
        {label}
      </Button>
    </ActionForm>
  )
}

export default async function NumbersAdminPage() {
  await connection()
  await requireProductOwner()
  const [businesses, rows] = await Promise.all([businessOptions(), allNumbers()])
  const waiting = rows.filter((r) => r.status === 'requested').length

  return (
    <>
      <PageHeader
        title="Phone numbers"
        description="Requests from businesses, and the numbers they have. Type a number here to give it. A phone company will connect the real number later; today a number is only a name for the practice call."
      />
      <Panel title="Give a number to a business">
        <ActionForm action={giveNumber} clearWhenSaved className="grid gap-3 p-5 md:grid-cols-3">
          <label className="flex flex-col gap-1.5 text-sm">
            <span className="text-muted-foreground">Business</span>
            <select name="business" className={control}>
              {businesses.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          </label>
          <Field label="Phone number" name="number" required placeholder="+91 98765 43210" />
          <Button type="submit" size="lg" className="self-end" disabled={businesses.length === 0}>
            Give this number
          </Button>
        </ActionForm>
      </Panel>
      <Panel title={waiting ? `Numbers (${waiting} waiting for a number)` : 'Numbers'}>
        {rows.length === 0 ? (
          <p className="p-5 text-sm text-muted-foreground">No requests yet.</p>
        ) : (
          <ul className="divide-y divide-border">
            {rows.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3 text-sm">
                <div>
                  <p className="font-medium">{r.business}</p>
                  <p className="text-muted-foreground">
                    {r.number ? formatNumber(r.number) : 'Waiting for a number'} · asked on {r.requestedAt.toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata' })}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Badge tone={r.status === 'active' ? 'primary' : r.status === 'paused' ? 'danger' : 'signal'}>{statusNames[r.status]}</Badge>
                  {r.status === 'active' && <Move id={r.id} move="pause" label="Pause" />}
                  {r.status === 'paused' && <Move id={r.id} move="resume" label="Resume" />}
                  <Move id={r.id} move="release" label={r.status === 'requested' ? 'Decline' : 'Release'} />
                </div>
              </li>
            ))}
          </ul>
        )}
      </Panel>
    </>
  )
}

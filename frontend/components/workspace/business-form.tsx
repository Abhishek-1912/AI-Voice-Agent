'use client'

import { startTransition, useActionState } from 'react'
import { saveBusinessInfo, type FormState } from '@/app/actions/workspace'
import { Button } from '@/components/ui/button'
import { Field, FormStatus } from '@/components/workspace/form-fields'
import { OrgField } from '@/components/workspace/org-field'
import { weekDays } from '@/lib/hours'

const initial: FormState = { ok: false }
const area =
  'w-full rounded-lg border border-input bg-card px-3 py-2 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/30'

type Values = { name: string; address: string; fees: string; info: string; opens: string; closes: string; closedDays: number }

export function BusinessForm({ org, ...values }: Values & { org: number }) {
  const [state, action, pending] = useActionState(saveBusinessInfo, initial)

  // Submitting this way keeps what was typed when there is an error.
  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    startTransition(() => action(form))
  }

  const box = (label: string, name: 'address' | 'fees' | 'info', max: number, rows: number, placeholder: string) => (
    <label className="flex flex-col gap-1.5 text-sm md:col-span-2">
      <span className="text-muted-foreground">{label}</span>
      <textarea name={name} rows={rows} maxLength={max} placeholder={placeholder} defaultValue={values[name]} className={area} />
    </label>
  )

  return (
    <form action={action} onSubmit={submit} className="grid gap-4 p-5 md:grid-cols-2">
      <OrgField id={org} />
      <div className="md:col-span-2">
        <Field label="Business name" name="name" defaultValue={values.name} required maxLength={120} />
      </div>
      <Field label="Opens at" name="opens" type="time" step={1800} defaultValue={values.opens} required />
      <Field label="Closes at" name="closes" type="time" step={1800} defaultValue={values.closes} required />
      <fieldset className="flex flex-wrap gap-x-4 gap-y-2 text-sm md:col-span-2">
        <legend className="mb-1.5 text-muted-foreground">Weekly holiday (tick the days you are closed)</legend>
        {weekDays.map((day, i) => (
          <label key={day} className="flex items-center gap-1.5">
            <input type="checkbox" name={`closed-${day}`} defaultChecked={Boolean(values.closedDays & (1 << i))} />
            {day}
          </label>
        ))}
      </fieldset>
      {box('Address', 'address', 300, 2, '2nd floor, above City Pharmacy, KPHB, Hyderabad')}
      {box('Fees and prices', 'fees', 600, 3, 'Consultation 500 rupees. Follow-up within 7 days is free.')}
      {box('Anything else callers ask', 'info', 1500, 4, 'Parking is available. Bring old reports.')}
      <div className="flex items-center gap-3 md:col-span-2">
        <Button type="submit" size="lg" disabled={pending}>
          {pending ? 'Saving…' : 'Save'}
        </Button>
        <FormStatus state={state} />
      </div>
    </form>
  )
}

'use client'

import { useActionState } from 'react'
import { addAppointment, type FormState } from '@/app/actions/workspace'
import { Button } from '@/components/ui/button'
import { Field, FormStatus } from '@/components/workspace/form-fields'
import { OrgField } from '@/components/workspace/org-field'

const initial: FormState = { ok: false }

export function AppointmentForm({ org }: { org: number }) {
  const [state, action, pending] = useActionState(addAppointment, initial)
  return (
    <form action={action} className="grid gap-4 p-5 md:grid-cols-3 md:items-end">
      <OrgField id={org} />
      <Field label="Name" name="name" required maxLength={120} autoComplete="off" />
      <Field label="Date and time (India)" name="startsAt" type="datetime-local" step={1800} required />
      <div className="flex items-center gap-3">
        <Button type="submit" size="lg" disabled={pending}>
          {pending ? 'Saving…' : 'Add'}
        </Button>
        <FormStatus state={state} />
      </div>
    </form>
  )
}

'use client'

import { useActionState } from 'react'
import { addSuppression, removeSuppression } from '@/app/actions/suppression'
import type { FormState } from '@/app/actions/workspace'
import { Button } from '@/components/ui/button'
import { Field, FormStatus } from '@/components/workspace/form-fields'
import { OrgField } from '@/components/workspace/org-field'

export function AddSuppressionForm({ org }: { org: number }) {
  const [state, action, pending] = useActionState<FormState, FormData>(addSuppression, { ok: false })
  return (
    <form action={action} className="grid gap-4 p-5 md:grid-cols-3">
      <OrgField id={org} />
      <Field label="Phone" name="phone" type="tel" required maxLength={24} placeholder="+91 98765 43210" />
      <Field label="Note (optional)" name="reason" maxLength={200} placeholder="Asked us on the phone" />
      <div className="flex items-end justify-between gap-3">
        <FormStatus state={state} />
        <Button type="submit" size="lg" disabled={pending} className="ml-auto">
          {pending ? 'Adding…' : 'Add number'}
        </Button>
      </div>
    </form>
  )
}

export function RemoveSuppressionForm({ org, id }: { org: number; id: string }) {
  const [state, action, pending] = useActionState<FormState, FormData>(removeSuppression, { ok: false })
  return (
    <details>
      <summary className="cursor-pointer text-sm text-primary">Take off the list</summary>
      <form action={action} className="mt-2 flex flex-wrap items-end gap-2">
        <OrgField id={org} />
        <input type="hidden" name="id" value={id} />
        <Field label="Why?" name="reason" required maxLength={200} />
        <Button type="submit" variant="outline" disabled={pending}>
          Confirm
        </Button>
        <FormStatus state={state} />
      </form>
    </details>
  )
}

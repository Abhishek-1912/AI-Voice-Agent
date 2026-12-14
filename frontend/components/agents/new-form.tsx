'use client'

import { useActionState } from 'react'
import { createAgentAction } from '@/app/actions/agents'
import type { FormState } from '@/app/actions/workspace'
import { Button } from '@/components/ui/button'
import { Field, FormStatus, SelectField } from '@/components/workspace/form-fields'
import { OrgField } from '@/components/workspace/org-field'
import { callerLanguages } from '@/lib/templates'

export function NewAgentForm({ org, template, name, role }: { org: number; template: string; name: string; role: string }) {
  const [state, action, pending] = useActionState<FormState, FormData>(createAgentAction, { ok: false })
  return (
    <form action={action} className="grid gap-4 p-5 md:grid-cols-2">
      <input type="hidden" name="template" value={template} />
      <OrgField id={org} />
      <Field label="Name" name="name" required maxLength={120} defaultValue={name} />
      <Field label="Role" name="role" maxLength={120} defaultValue={role} />
      <SelectField label="Language" name="language" options={callerLanguages} defaultValue="Telugu" />
      <div className="flex items-center gap-4 md:col-span-2">
        <Button type="submit" size="lg" disabled={pending}>
          {pending ? 'Creating...' : 'Create draft'}
        </Button>
        <FormStatus state={state} />
      </div>
    </form>
  )
}

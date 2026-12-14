'use client'

import { useActionState } from 'react'
import { saveAiCaller, type FormState } from '@/app/actions/workspace'
import { Button } from '@/components/ui/button'
import { Field, FormStatus, SelectField } from '@/components/workspace/form-fields'
import { OrgField } from '@/components/workspace/org-field'
import { callerLanguages } from '@/lib/templates'

export type CallerValues = {
  id?: number
  name: string
  language?: string
  greeting: string
  instructions: string
  collect: string
}

const areaClass =
  'w-full rounded-lg border border-input bg-card px-3 py-2 text-sm leading-relaxed outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/30'

export function CallerForm({ org, values }: { org: number; values: CallerValues }) {
  const [state, action, pending] = useActionState<FormState, FormData>(saveAiCaller, { ok: false })

  return (
    <form action={action} className="grid gap-4 p-5 md:grid-cols-2">
      <input type="hidden" name="id" value={values.id ?? 0} />
      <OrgField id={org} />
      <Field label="Name" name="name" required maxLength={120} defaultValue={values.name} />
      <SelectField label="Language" name="language" options={callerLanguages} defaultValue={values.language ?? 'Telugu'} />
      <Field label="First thing it says" name="greeting" required maxLength={400} defaultValue={values.greeting} className="md:col-span-2" />
      <p className="text-xs text-muted-foreground md:col-span-2">
        Every call first says that it is an AI assistant and that the call is recorded. You cannot turn this off, so do not
        repeat it above.
      </p>
      <label className="flex flex-col gap-1.5 text-sm md:col-span-2">
        <span className="text-muted-foreground">What should it do? *</span>
        <textarea name="instructions" required maxLength={4000} rows={5} defaultValue={values.instructions} className={areaClass} />
      </label>
      <Field label="Details to collect" name="collect" maxLength={500} defaultValue={values.collect} className="md:col-span-2" />
      <div className="flex items-center gap-4 md:col-span-2">
        <Button type="submit" size="lg" disabled={pending}>
          {pending ? 'Saving...' : 'Save'}
        </Button>
        <FormStatus state={state} />
      </div>
    </form>
  )
}

'use client'

import { useActionState } from 'react'
import { saveCallingRules } from '@/app/actions/calling-rules'
import type { FormState } from '@/app/actions/workspace'
import { Button } from '@/components/ui/button'
import { Field, FormStatus } from '@/components/workspace/form-fields'
import { OrgField } from '@/components/workspace/org-field'
import { CEILING, type Settings } from '@/lib/calling-rules'
import { clockTime, timeValue } from '@/lib/hours'

export function CallingRulesForm({ org, rules, canEdit }: { org: number; rules: Settings; canEdit: boolean }) {
  const [state, action, pending] = useActionState<FormState, FormData>(saveCallingRules, { ok: false })
  return (
    <form action={action} className="flex flex-col gap-4 p-5">
      <OrgField id={org} />
      <p className="text-sm text-muted-foreground">
        Outbound phone calling is not switched on yet, so no one is called. These rules will apply when it is. The widest allowed hours are{' '}
        {clockTime(CEILING.from)} to {clockTime(CEILING.to)}, India time.
      </p>
      <fieldset disabled={!canEdit} className="grid gap-4 md:grid-cols-4">
        <legend className="sr-only">Calling rules</legend>
        <Field label="Call from" name="from" type="time" required defaultValue={timeValue(rules.from)} />
        <Field label="Call until" name="to" type="time" required defaultValue={timeValue(rules.to)} />
        <Field label="Per number, per day" name="perDay" type="number" required min={1} max={CEILING.perDay} defaultValue={rules.perDay} />
        <Field label="Per number, in 7 days" name="perWeek" type="number" required min={1} max={CEILING.perWeek} defaultValue={rules.perWeek} />
      </fieldset>
      <div className="flex items-center justify-between gap-3">
        <FormStatus state={state} />
        {canEdit && (
          <Button type="submit" size="lg" disabled={pending} className="ml-auto">
            {pending ? 'Saving…' : 'Save rules'}
          </Button>
        )}
      </div>
    </form>
  )
}

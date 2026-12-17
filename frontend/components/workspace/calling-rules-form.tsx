'use client'

import { useActionState } from 'react'
import { saveCallingRules } from '@/app/actions/calling-rules'
import type { FormState } from '@/app/actions/workspace'
import { Button } from '@/components/ui/button'
import { Field, FormStatus } from '@/components/workspace/form-fields'
import { OrgField } from '@/components/workspace/org-field'
import { CEILING, MAX_HOLIDAYS, type Settings } from '@/lib/calling-rules'
import { clockTime, timeValue, weekDays } from '@/lib/hours'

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
      <fieldset disabled={!canEdit} className="flex flex-col gap-2">
        <legend className="text-sm text-muted-foreground">Call on these days (at least one must stay ticked)</legend>
        <div className="flex flex-wrap gap-x-5 gap-y-2">
          {weekDays.map((day, i) => (
            <label key={day} className="flex items-center gap-2 text-sm">
              <input type="checkbox" name={`open-${i}`} defaultChecked={!((rules.closedDays ?? 0) & (1 << i))} />
              {day}
            </label>
          ))}
        </div>
      </fieldset>
      <label className="flex flex-col gap-1.5 text-sm">
        <span className="text-muted-foreground">Holidays: dates with no calls, one per line, like 2026-12-25 (up to {MAX_HOLIDAYS})</span>
        <textarea
          name="holidays"
          rows={3}
          disabled={!canEdit}
          defaultValue={(rules.holidays ?? []).join('\n')}
          className="rounded-lg border border-input bg-background px-3 py-2 font-mono text-sm"
        />
      </label>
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

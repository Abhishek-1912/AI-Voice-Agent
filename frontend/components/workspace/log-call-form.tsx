'use client'

import { useActionState, useEffect, useRef } from 'react'
import { logCall, type FormState } from '@/app/actions/workspace'
import { Button } from '@/components/ui/button'
import { Field, FormStatus, SelectField } from '@/components/workspace/form-fields'
import { OrgField } from '@/components/workspace/org-field'
import { Panel } from '@/components/workspace/primitives'

const initial: FormState = { ok: false }

export function LogCallForm({ org, onDone }: { org: number; onDone: () => void }) {
  const [state, action, pending] = useActionState(logCall, initial)
  const formRef = useRef<HTMLFormElement>(null)

  useEffect(() => {
    if (state.ok) formRef.current?.reset()
  }, [state])

  return (
    <Panel title="Log a call" action={<Button variant="ghost" size="sm" onClick={onDone}>Close</Button>}>
      <form ref={formRef} action={action} className="grid gap-4 p-5 md:grid-cols-3">
        <OrgField id={org} />
        <Field label="Contact" name="contact" required maxLength={120} autoComplete="off" />
        <Field label="Phone" name="phone" required type="tel" placeholder="+91 98765 43210" maxLength={24} />
        <SelectField label="Direction" name="direction" options={['Outbound', 'Inbound']} />
        <SelectField label="Status" name="status" options={['Completed', 'Transferred', 'No answer', 'Busy', 'Failed']} />
        <Field label="Outcome" name="outcome" required placeholder="Appointment booked" maxLength={160} />
        <Field label="Duration (min)" name="minutes" type="number" min={0} max={240} step="0.1" defaultValue="0" />
        <Field label="Language" name="language" placeholder="Hindi" maxLength={40} />
        <Field label="Campaign" name="campaign" placeholder="Optional" maxLength={120} />
        <label className="flex flex-col gap-1.5 text-sm md:col-span-3">
          <span className="text-muted-foreground">Summary</span>
          <textarea
            name="summary"
            rows={3}
            maxLength={2000}
            className="w-full rounded-lg border border-input bg-card px-3 py-2 text-sm leading-relaxed outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/30"
          />
        </label>
        <div className="flex items-center justify-between gap-3 md:col-span-3">
          <FormStatus state={state} />
          <Button type="submit" size="lg" disabled={pending} className="ml-auto">
            {pending ? 'Saving…' : 'Save call'}
          </Button>
        </div>
      </form>
    </Panel>
  )
}

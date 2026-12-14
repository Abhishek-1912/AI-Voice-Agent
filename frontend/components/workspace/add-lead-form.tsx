'use client'

import { useActionState, useEffect, useRef } from 'react'
import { createLead, type FormState } from '@/app/actions/workspace'
import { Button } from '@/components/ui/button'
import { Field, FormStatus, SelectField } from '@/components/workspace/form-fields'
import { OrgField } from '@/components/workspace/org-field'
import { Panel } from '@/components/workspace/primitives'
import { leadStages } from '@/lib/demo-data'

const initial: FormState = { ok: false }

export function AddLeadForm({ org, onDone }: { org: number; onDone: () => void }) {
  const [state, action, pending] = useActionState(createLead, initial)
  const formRef = useRef<HTMLFormElement>(null)

  useEffect(() => {
    if (state.ok) formRef.current?.reset()
  }, [state])

  return (
    <Panel title="New lead" action={<Button variant="ghost" size="sm" onClick={onDone}>Close</Button>}>
      <form ref={formRef} action={action} className="grid gap-4 p-5 md:grid-cols-3">
        <OrgField id={org} />
        <Field label="Name" name="name" required maxLength={120} autoComplete="off" />
        <Field label="Phone" name="phone" required type="tel" placeholder="+91 98765 43210" maxLength={24} />
        <Field label="Source" name="source" placeholder="Website form" maxLength={60} />
        <Field label="Interest" name="interest" placeholder="3BHK · Sector 62" maxLength={120} />
        <Field label="Budget" name="budget" placeholder="₹1.2–1.4 Cr" maxLength={60} />
        <Field label="Owner" name="owner" placeholder="Unassigned" maxLength={80} />
        <SelectField label="Stage" name="stage" options={leadStages} defaultValue="New" />
        <SelectField label="Consent" name="consent" options={['Missing', 'Verified', 'Revoked']} defaultValue="Missing" />
        <div className="flex items-end justify-between gap-3 md:col-span-1">
          <FormStatus state={state} />
          <Button type="submit" size="lg" disabled={pending} className="ml-auto">
            {pending ? 'Saving…' : 'Save lead'}
          </Button>
        </div>
      </form>
    </Panel>
  )
}

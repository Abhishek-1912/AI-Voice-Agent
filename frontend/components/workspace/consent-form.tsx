'use client'

import { useActionState, useState } from 'react'
import { saveConsent } from '@/app/actions/consent'
import type { FormState } from '@/app/actions/workspace'
import { Button } from '@/components/ui/button'
import { ConsentFields } from '@/components/workspace/consent-fields'
import { FormStatus } from '@/components/workspace/form-fields'
import { OrgField } from '@/components/workspace/org-field'
import { Panel } from '@/components/workspace/primitives'

export function ConsentForm({ org, leadId }: { org: number; leadId: number }) {
  const [state, action, pending] = useActionState<FormState, FormData>(saveConsent, { ok: false })
  const [status, setStatus] = useState<'granted' | 'withdrawn'>('granted')

  return (
    <Panel title="Record what they told you">
      <form action={action} className="flex flex-col gap-4 p-5">
        <OrgField id={org} />
        <input type="hidden" name="leadId" value={leadId} />
        <div className="flex flex-wrap gap-4 text-sm">
          {(['granted', 'withdrawn'] as const).map((value) => (
            <label key={value} className="flex items-center gap-2">
              <input type="radio" name="status" value={value} checked={status === value} onChange={() => setStatus(value)} className="size-4 accent-primary" />
              {value === 'granted' ? 'They agreed to be called' : 'They asked us to stop'}
            </label>
          ))}
        </div>
        <ConsentFields key={status} granted={status === 'granted'} />
        <div className="flex items-center justify-between gap-3">
          <FormStatus state={state} />
          <Button type="submit" size="lg" disabled={pending} className="ml-auto">
            {pending ? 'Saving…' : 'Save record'}
          </Button>
        </div>
      </form>
    </Panel>
  )
}

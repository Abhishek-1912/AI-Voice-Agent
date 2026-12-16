'use client'

import { useActionState } from 'react'
import { importLeads, type ImportState } from '@/app/actions/workspace'
import { Button } from '@/components/ui/button'
import { ConsentFields } from '@/components/workspace/consent-fields'
import { FormStatus } from '@/components/workspace/form-fields'
import { OrgField } from '@/components/workspace/org-field'
import { Panel } from '@/components/workspace/primitives'

export function ImportLeadsForm({ org }: { org: number }) {
  const [state, action, pending] = useActionState<ImportState, FormData>(importLeads, { ok: false })

  return (
    <Panel title="Upload customer list">
      <form action={action} className="flex flex-col gap-3 p-5">
        <OrgField id={org} />
        <p className="text-sm text-muted-foreground">
          A CSV file with columns name and phone. Optional: consent (yes or no), interest, budget. In Excel, use Save As
          and choose CSV UTF-8.{' '}
          <a href="/leads-sample.csv" download className="text-primary hover:underline">
            Download a sample
          </a>
        </p>
        <div className="flex flex-wrap items-center gap-3">
          <label className="text-sm">
            <span className="sr-only">CSV file</span>
            <input type="file" name="file" accept=".csv,text/csv" required />
          </label>
          <Button type="submit" size="lg" disabled={pending}>
            {pending ? 'Uploading...' : 'Upload'}
          </Button>
        </div>
        <p className="text-xs text-muted-foreground">
          Write yes under consent only for people who agreed to receive calls. If anyone has yes, fill in the lines below:
          they are kept as the proof for those people.
        </p>
        <ConsentFields granted optional />
        <FormStatus state={state} />
        {state.rejected && state.rejected.length > 0 && (
          <ul className="text-sm text-destructive">
            {state.rejected.map((r) => (
              <li key={r}>{r}</li>
            ))}
          </ul>
        )}
      </form>
    </Panel>
  )
}

'use client'

import { useContext, useRef, useState } from 'react'
import { Touched } from '@/components/agents/studio-form'
import { Button } from '@/components/ui/button'
import { MAX_FIELDS, MAX_LABEL, type AgentConfig } from '@/lib/agents/config'

const control = 'h-10 w-full rounded-lg border border-input bg-card px-3 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/30'
type Row = AgentConfig['fields'][number] & { id: number }
const blank = (id: number): Row => ({ id, key: '', label: '', ask: '', required: false })

/** The questions an employee asks each caller: add, remove and reorder. A row without a question is not kept. */
export function LeadQuestions({ fields, edit }: { fields: AgentConfig['fields']; edit: boolean }) {
  // One empty row is always there to start from, so a form works before the page has loaded its scripts.
  const [rows, setRows] = useState<Row[]>(() => {
    const kept = fields.map((f, id) => ({ ...f, id }))
    return edit && kept.length < MAX_FIELDS ? [...kept, blank(kept.length)] : kept
  })
  const next = useRef(MAX_FIELDS + 1)
  const touched = useContext(Touched)
  const change = (make: (rows: Row[]) => Row[]) => {
    setRows(make)
    touched()
  }

  return (
    <div className="flex flex-col gap-3 md:col-span-2">
      <p className="text-sm text-muted-foreground">
        What should it find out from a caller? A lead is marked &quot;Qualified&quot; when every required question is answered.
      </p>
      {rows.map((row, i) => (
        <fieldset key={row.id} className="grid gap-3 rounded-lg border border-border p-3 md:grid-cols-2">
          <input type="hidden" name={`q${i}-key`} value={row.key} />
          <label className="flex flex-col gap-1.5 text-sm">
            <span className="text-muted-foreground">{`Question ${i + 1}: what to find out`}</span>
            <input name={`q${i}-label`} defaultValue={row.label} maxLength={MAX_LABEL} placeholder="Name" className={control} />
          </label>
          <label className="flex flex-col gap-1.5 text-sm">
            <span className="text-muted-foreground">How to ask it (optional)</span>
            <input name={`q${i}-ask`} defaultValue={row.ask} maxLength={500} placeholder="May I have your name?" className={control} />
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" name={`q${i}-required`} defaultChecked={row.required} className="size-4" />
            Required
          </label>
          {edit && (
            <div className="flex flex-wrap justify-end gap-2">
              {i > 0 && (
                <Button type="button" variant="outline" size="sm" onClick={() => change((all) => all.map((r, at) => (at === i - 1 ? all[i] : at === i ? all[i - 1] : r)))}>
                  Move up
                </Button>
              )}
              <Button type="button" variant="outline" size="sm" onClick={() => change((all) => all.filter((r) => r.id !== row.id))}>
                Remove
              </Button>
            </div>
          )}
        </fieldset>
      ))}
      {edit && rows.length < MAX_FIELDS && (
        <div>
          <Button type="button" variant="outline" size="sm" onClick={() => change((all) => [...all, blank(next.current++)])}>
            Add a question
          </Button>
        </div>
      )}
    </div>
  )
}

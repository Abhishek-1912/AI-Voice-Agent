'use client'

import { useState } from 'react'

/** A labelled box of text with a count of the characters left. */
export function TextArea({ label, name, rows = 4, maxLength, defaultValue, required, hint }: {
  label: string
  name: string
  rows?: number
  maxLength: number
  defaultValue?: string
  required?: boolean
  hint?: string
}) {
  const [length, setLength] = useState((defaultValue ?? '').length)
  return (
    <label className="flex flex-col gap-1.5 text-sm md:col-span-2">
      <span className="text-muted-foreground">
        {label}
        {required && <span aria-hidden="true"> *</span>}
      </span>
      <textarea
        name={name}
        rows={rows}
        required={required}
        maxLength={maxLength}
        defaultValue={defaultValue}
        onChange={(event) => setLength(event.target.value.length)}
        className="w-full rounded-lg border border-input bg-card px-3 py-2 text-sm leading-relaxed outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/30"
      />
      <span className="flex justify-between gap-3 text-xs text-muted-foreground">
        <span>{hint}</span>
        <span className="whitespace-nowrap">{`${length} of ${maxLength}`}</span>
      </span>
    </label>
  )
}

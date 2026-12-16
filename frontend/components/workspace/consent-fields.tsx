'use client'

import { Field } from '@/components/workspace/form-fields'
import { methods, todayInIndia, WORDING_MAX } from '@/lib/consent-rules'
import { cn } from '@/lib/utils'

/** How and when someone gave or withdrew consent, and in what words. `optional`: the server decides if it is needed. */
export function ConsentFields({ granted, optional, className }: { granted: boolean; optional?: boolean; className?: string }) {
  const control = 'h-10 w-full rounded-lg border border-input bg-card px-3 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/30'
  return (
    <fieldset className={cn('grid gap-4 md:grid-cols-3', className)}>
      <legend className="sr-only">Proof of consent</legend>
      <label className="flex flex-col gap-1.5 text-sm">
        <span className="text-muted-foreground">How did they tell you?{!optional && ' *'}</span>
        <select name="consentMethod" required={!optional} defaultValue="" className={control}>
          <option value="">Choose…</option>
          {Object.entries(methods).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </label>
      <Field label="When (empty means today)" name="consentDate" type="date" max={todayInIndia()} />
      <Field
        label={granted ? 'What did they agree to?' : 'Note (optional)'}
        name="consentWording"
        required={granted && !optional}
        maxLength={WORDING_MAX}
        placeholder={granted ? 'They asked us to call about appointments' : 'Asked us to stop calling'}
      />
    </fieldset>
  )
}

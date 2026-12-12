'use client'

import { useActionState } from 'react'
import type { FormState } from '@/app/actions/workspace'
import { FormStatus } from '@/components/workspace/form-fields'

/** A form for one server action, showing what it answered. */
export function ActionForm({
  action,
  className,
  children,
}: {
  action: (prev: FormState, form: FormData) => Promise<FormState>
  className?: string
  children: React.ReactNode
}) {
  const [state, run] = useActionState(action, { ok: false })
  return (
    <form action={run} className={className}>
      {children}
      <FormStatus state={state} />
    </form>
  )
}

'use client'

import { startTransition, useActionState, useState } from 'react'
import type { FormState } from '@/app/actions/workspace'
import { FormStatus } from '@/components/workspace/form-fields'

/**
 * A form for one server action, showing what it answered. What was typed stays, so a refused change can be put
 * right; `clearWhenSaved` empties it for the next entry. Without JavaScript it is an ordinary form.
 */
export function ActionForm({
  action,
  className,
  clearWhenSaved,
  children,
}: {
  action: (prev: FormState, form: FormData) => Promise<FormState>
  className?: string
  clearWhenSaved?: boolean
  children: React.ReactNode
}) {
  const [state, run, pending] = useActionState(action, { ok: false })
  const [answered, setAnswered] = useState(state)
  const [saved, setSaved] = useState(0)
  if (answered !== state) {
    setAnswered(state)
    if (state.ok && clearWhenSaved) setSaved(saved + 1)
  }
  return (
    <form
      action={run}
      className={className}
      onSubmit={(event) => {
        event.preventDefault()
        const data = new FormData(event.currentTarget)
        startTransition(() => run(data))
      }}
    >
      {/* Nothing can be sent twice while the first is being worked on. */}
      <fieldset key={saved} disabled={pending} className="contents">
        {children}
      </fieldset>
      <FormStatus state={state} />
    </form>
  )
}

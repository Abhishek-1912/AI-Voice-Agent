'use client'

import { createContext, startTransition, useActionState, useEffect, useRef, useState } from 'react'
import type { FormState } from '@/app/actions/workspace'
import { Button } from '@/components/ui/button'
import { FormStatus } from '@/components/workspace/form-fields'
import { OrgField } from '@/components/workspace/org-field'

/** For parts of a form that change it without typing, such as removing a row. */
export const Touched = createContext<() => void>(() => {})

/**
 * The form of one tab. It keeps what was typed when a save is refused, and warns before unsaved text is left.
 * Without JavaScript it is an ordinary form.
 */
export function StudioForm({
  action,
  org,
  id,
  section,
  revision,
  edit,
  children,
}: {
  action: (prev: FormState, form: FormData) => Promise<FormState>
  org: number
  id: number
  section: string
  revision: number
  edit: boolean
  children: React.ReactNode
}) {
  const [state, run, pending] = useActionState(action, { ok: false })
  const [dirty, setDirty] = useState(false)
  // The boxes show the settings as of `drawn`; a save says it was made from `base`. While there is unsaved typing,
  // both stay, so that someone else's newer change is refused instead of overwritten.
  const [drawn, setDrawn] = useState(revision)
  const [base, setBase] = useState(revision)
  const [answered, setAnswered] = useState(state)
  const typed = useRef(0)
  const sent = useRef(0)

  if (!dirty && drawn !== revision) {
    setDrawn(revision)
    setBase(revision)
  }
  // Our own save went through: what is typed since then builds on it.
  if (answered !== state) {
    setAnswered(state)
    if (state.ok) setBase(revision)
  }

  // Only an accepted save, with nothing typed meanwhile, makes the form clean. A refused one keeps the warning.
  useEffect(() => {
    if (state.ok && typed.current === sent.current) setDirty(false)
  }, [state])

  useEffect(() => {
    if (!dirty) return
    const leaving = (event: BeforeUnloadEvent) => event.preventDefault()
    // Links inside the app change the page without unloading it.
    const following = (event: MouseEvent) => {
      if ((event.target as Element).closest('a[href]') && !window.confirm('Leave without saving your changes?')) {
        event.preventDefault()
        event.stopPropagation()
      }
    }
    window.addEventListener('beforeunload', leaving)
    document.addEventListener('click', following, true)
    return () => {
      window.removeEventListener('beforeunload', leaving)
      document.removeEventListener('click', following, true)
    }
  }, [dirty])

  const touched = () => {
    typed.current++
    setDirty(true)
  }

  return (
    <form
      action={run}
      onChange={touched}
      onSubmit={(event) => {
        event.preventDefault()
        const data = new FormData(event.currentTarget)
        sent.current = typed.current
        startTransition(() => run(data))
      }}
    >
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="section" value={section} />
      <input type="hidden" name="revision" value={base} />
      <OrgField id={org} />
      <fieldset key={drawn} disabled={!edit} className="grid gap-4 p-5 md:grid-cols-2">
        <Touched.Provider value={touched}>{children}</Touched.Provider>
      </fieldset>
      {edit && (
        <div className="flex flex-wrap items-center gap-4 px-5 pb-5">
          <Button type="submit" size="lg" disabled={pending}>
            {pending ? 'Saving...' : 'Save draft'}
          </Button>
          <FormStatus state={state} />
        </div>
      )}
    </form>
  )
}

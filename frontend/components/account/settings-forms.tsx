'use client'

import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Field } from '@/components/workspace/form-fields'
import { authClient } from '@/lib/auth-client'

type Send = (data: FormData) => Promise<{ error: { message?: string; code?: string } | null }>

function SettingsForm({ send, button, done, clear, children }: { send: Send; button: string; done: string; clear?: boolean; children: React.ReactNode }) {
  const [state, setState] = useState({ pending: false, ok: false, error: '' })
  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    setState({ pending: true, ok: false, error: '' })
    const { error } = await send(new FormData(form))
    const message = error?.code === 'INVALID_PASSWORD' ? 'The current password is not right.' : (error?.message ?? 'Something went wrong. Try again.')
    if (!error && clear) form.reset()
    setState({ pending: false, ok: !error, error: error ? message : '' })
  }
  return (
    <form onSubmit={submit} method="post" className="flex flex-col gap-3 p-5">
      {children}
      {state.error && <p role="alert" className="text-sm text-destructive">{state.error}</p>}
      {state.ok && <p role="status" className="text-sm text-primary">{done}</p>}
      <Button type="submit" size="lg" disabled={state.pending}>{state.pending ? 'Please wait...' : button}</Button>
    </form>
  )
}

export function NameForm({ name }: { name: string }) {
  const router = useRouter()
  return (
    <SettingsForm
      button="Save name"
      done="Saved."
      send={async (data) => {
        const result = await authClient.updateUser({ name: String(data.get('name')) })
        if (!result.error) router.refresh()
        return result
      }}
    >
      <Field label="Your name" name="name" required maxLength={100} defaultValue={name} autoComplete="name" />
    </SettingsForm>
  )
}

export function PasswordForm() {
  return (
    <SettingsForm
      button="Change password"
      clear
      done="Your password is changed. Other devices are signed out."
      send={(data) =>
        authClient.changePassword({
          currentPassword: String(data.get('currentPassword')),
          newPassword: String(data.get('newPassword')),
          revokeOtherSessions: true,
        })
      }
    >
      <Field label="Current password" name="currentPassword" type="password" required autoComplete="current-password" />
      <Field label="New password (at least 8 characters)" name="newPassword" type="password" required minLength={8} autoComplete="new-password" />
    </SettingsForm>
  )
}

'use client'

import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Field } from '@/components/workspace/form-fields'
import { authClient } from '@/lib/auth-client'

/** Turning two-step login on (password, then the first code) or off (password). */
export function TwoStep({ enabled }: { enabled: boolean }) {
  const [setup, setSetup] = useState<{ totpURI: string; backupCodes: string[] } | null>(null)
  const [error, setError] = useState('')
  const [pending, setPending] = useState(false)

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    setError('')
    setPending(true)
    if (setup) {
      const { error } = await authClient.twoFactor.verifyTotp({ code: String(data.get('code')).trim() })
      if (error) setError('That code is not right. Use the newest one in your app.')
      else return window.location.reload()
    } else if (enabled) {
      const { error } = await authClient.twoFactor.disable({ password: String(data.get('password')) })
      if (error) setError(error.message ?? 'Something went wrong. Try again.')
      else return window.location.reload()
    } else {
      const result = await authClient.twoFactor.enable({ password: String(data.get('password')) })
      if (result.error) setError(result.error.message ?? 'Something went wrong. Try again.')
      else setSetup(result.data as { totpURI: string; backupCodes: string[] })
    }
    setPending(false)
  }

  return (
    <form onSubmit={submit} method="post" className="flex flex-col gap-3 p-5 text-sm">
      {setup ? (
        <>
          <p>1. In Google Authenticator (or any similar app), choose to enter a setup key, and type this one:</p>
          <p className="break-all rounded-lg bg-muted p-3 font-mono">{new URL(setup.totpURI).searchParams.get('secret')}</p>
          <p>2. Keep these one-time codes somewhere safe. Each gets you in once if you lose your phone:</p>
          <p className="rounded-lg bg-muted p-3 font-mono">{setup.backupCodes.join('  ')}</p>
          <p>3. Type the code your app shows now.</p>
          <Field label="Six-digit code" name="code" inputMode="numeric" autoComplete="one-time-code" required />
        </>
      ) : (
        <Field label="Your password" name="password" type="password" autoComplete="current-password" required />
      )}
      {error && <p role="alert" className="text-destructive">{error}</p>}
      <Button type="submit" size="lg" disabled={pending}>
        {pending ? 'Please wait...' : setup ? 'Finish' : enabled ? 'Turn it off' : 'Start'}
      </Button>
    </form>
  )
}

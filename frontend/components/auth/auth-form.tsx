'use client'

import Link from 'next/link'
import { useState } from 'react'
import { Logo } from '@/components/logo'
import { Button } from '@/components/ui/button'
import { Field } from '@/components/workspace/form-fields'
import { authClient } from '@/lib/auth-client'

export function AuthForm({ mode, invite }: { mode: 'login' | 'signup'; invite?: string }) {
  const [error, setError] = useState('')
  const [pending, setPending] = useState(false)
  const [sentTo, setSentTo] = useState('')
  // Two-step login: the password was right, and a code is wanted.
  const [wantsCode, setWantsCode] = useState(false)
  const signup = mode === 'signup'
  const next = invite ?? '/app'
  const keep = invite ? `?next=${encodeURIComponent(invite)}` : ''

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError('')
    setPending(true)
    const data = new FormData(event.currentTarget)
    const value = (key: string) => String(data.get(key) ?? '').trim()
    const password = String(data.get('password') ?? '')
    const result = signup
      ? await authClient.signUp.email({ email: value('email'), password, name: value('name'), businessName: value('businessName') || 'My business', callbackURL: next })
      : await authClient.signIn.email({ email: value('email'), password, callbackURL: next })
    if (result.error?.code === 'EMAIL_NOT_VERIFIED') {
      setError('Confirm your email first. We sent you a new link.')
      setPending(false)
      return
    }
    if (result.error) {
      setError(result.error.message ?? 'Something went wrong. Try again.')
      setPending(false)
      return
    }
    if (result.data && 'twoFactorRedirect' in result.data) {
      setWantsCode(true)
      setPending(false)
      return
    }
    // A new account cannot sign in until the link in the email is opened.
    if (signup) setSentTo(value('email'))
    else window.location.assign(next)
  }

  async function submitCode(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError('')
    setPending(true)
    const code = String(new FormData(event.currentTarget).get('code')).trim()
    // Six digits come from the app; anything else is one of the one-time codes.
    const { error } = /^\d{6}$/.test(code) ? await authClient.twoFactor.verifyTotp({ code }) : await authClient.twoFactor.verifyBackupCode({ code })
    if (!error) return window.location.assign(next)
    setError('That code is not right.')
    setPending(false)
  }

  if (wantsCode)
    return (
      <main data-auth-card className="mx-auto my-auto flex w-[calc(100%-2rem)] max-w-md flex-col gap-4 rounded-2xl border border-border bg-card p-7 shadow-xl shadow-ink/5">
        <h1 className="text-2xl font-semibold tracking-tight">Enter your code</h1>
        <form onSubmit={submitCode} method="post" className="flex flex-col gap-4">
          <Field label="Code from your authenticator app, or a one-time code" name="code" autoComplete="one-time-code" required />
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <Button type="submit" size="lg" disabled={pending}>{pending ? 'Please wait...' : 'Continue'}</Button>
        </form>
      </main>
    )

  if (sentTo)
    return (
      <main data-auth-card className="mx-auto my-auto flex w-[calc(100%-2rem)] max-w-md flex-col gap-4 rounded-2xl border border-border bg-card p-7 shadow-xl shadow-ink/5">
        <Link href="/" aria-label="UpliftCalls home">
          <Logo />
        </Link>
        <h1 className="text-2xl font-semibold tracking-tight">Check your email</h1>
        <p className="text-sm">We sent a link to {sentTo}. Open it to finish creating your account.</p>
        <p className="text-sm text-muted-foreground">No email? Sign in with the same password and we will send it again.</p>
        <Link href={`/login${keep}`} className="text-sm text-primary hover:underline">Go to sign in</Link>
      </main>
    )

  return (
    <main data-auth-card className="mx-auto my-auto flex w-[calc(100%-2rem)] max-w-md flex-col gap-6 rounded-2xl border border-border bg-card p-7 shadow-xl shadow-ink/5">
      <Link href="/" aria-label="UpliftCalls home">
        <Logo />
      </Link>
      <h1 className="text-2xl font-semibold tracking-tight">{signup ? 'Create your account' : 'Sign in'}</h1>
      <form onSubmit={submit} method="post" className="flex flex-col gap-4">
        {signup && (
          <>
            {!invite && <Field label="Business name" name="businessName" required maxLength={120} autoComplete="organization" />}
            <Field label="Your name" name="name" required maxLength={120} autoComplete="name" />
          </>
        )}
        <Field label="Email" name="email" type="email" required autoComplete="email" />
        <Field
          label={signup ? 'Password (at least 8 characters)' : 'Password'}
          name="password"
          type="password"
          required
          minLength={8}
          autoComplete={signup ? 'new-password' : 'current-password'}
        />
        {!signup && (
          <Link href="/forgot-password" className="self-start text-sm text-primary hover:underline">
            Forgot your password?
          </Link>
        )}
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        <Button type="submit" size="lg" disabled={pending}>
          {pending ? 'Please wait...' : signup ? 'Create account' : 'Sign in'}
        </Button>
      </form>
      <p className="text-sm text-muted-foreground">
        {signup ? 'Already have an account? ' : 'New here? '}
        <Link href={`${signup ? '/login' : '/signup'}${keep}`} className="text-primary hover:underline">
          {signup ? 'Sign in' : 'Create an account'}
        </Link>
      </p>
    </main>
  )
}

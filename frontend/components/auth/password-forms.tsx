'use client'

import Link from 'next/link'
import { useState } from 'react'
import { Logo } from '@/components/logo'
import { Button } from '@/components/ui/button'
import { Field } from '@/components/workspace/form-fields'
import { authClient } from '@/lib/auth-client'

function Shell({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <main data-auth-card className="mx-auto my-auto flex w-[calc(100%-2rem)] max-w-md flex-col gap-6 rounded-2xl border border-border bg-card p-7 shadow-xl shadow-ink/5">
      <Link href="/" aria-label="UpliftCalls home">
        <Logo />
      </Link>
      <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
      {children}
      <Link href="/login" className="text-sm text-primary hover:underline">
        Back to sign in
      </Link>
    </main>
  )
}

function useSubmit(send: (data: FormData) => Promise<{ error: { message?: string } | null }>) {
  const [state, setState] = useState({ pending: false, done: false, error: '' })
  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    setState({ pending: true, done: false, error: '' })
    const { error } = await send(data)
    setState({ pending: false, done: !error, error: error ? (error.message ?? 'Something went wrong. Try again.') : '' })
  }
  return { ...state, submit }
}

export function ForgotPasswordForm() {
  const { pending, done, error, submit } = useSubmit((data) =>
    authClient.requestPasswordReset({ email: String(data.get('email')).trim(), redirectTo: '/reset-password' }),
  )
  return (
    <Shell title="Forgot your password?">
      {done ? (
        <p role="status" className="text-sm">If there is an account for that email, we sent a link to choose a new password.</p>
      ) : (
        <form onSubmit={submit} method="post" className="flex flex-col gap-4">
          <Field label="Email" name="email" type="email" required autoComplete="email" />
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <Button type="submit" size="lg" disabled={pending}>{pending ? 'Please wait...' : 'Send the link'}</Button>
        </form>
      )}
    </Shell>
  )
}

export function ResetPasswordForm({ token }: { token: string }) {
  const { pending, done, error, submit } = useSubmit((data) =>
    authClient.resetPassword({ newPassword: String(data.get('password')), token }),
  )
  return (
    <Shell title="Choose a new password">
      {!token ? (
        <p role="alert" className="text-sm">
          This link is not valid any more. <Link href="/forgot-password" className="text-primary hover:underline">Ask for a new one</Link>.
        </p>
      ) : done ? (
        <p role="status" className="text-sm">Your password is changed. Sign in with the new one.</p>
      ) : (
        <form onSubmit={submit} method="post" className="flex flex-col gap-4">
          <Field label="New password (at least 8 characters)" name="password" type="password" required minLength={8} autoComplete="new-password" />
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <Button type="submit" size="lg" disabled={pending}>{pending ? 'Please wait...' : 'Change password'}</Button>
        </form>
      )}
    </Shell>
  )
}

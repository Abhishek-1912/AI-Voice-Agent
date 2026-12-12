'use client'

import Link from 'next/link'
import { useState } from 'react'
import { Logo } from '@/components/logo'
import { Button } from '@/components/ui/button'
import { Field } from '@/components/workspace/form-fields'
import { authClient } from '@/lib/auth-client'

export function AuthForm({ mode }: { mode: 'login' | 'signup' }) {
  const [error, setError] = useState('')
  const [pending, setPending] = useState(false)
  const signup = mode === 'signup'

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError('')
    setPending(true)
    const data = new FormData(event.currentTarget)
    const value = (key: string) => String(data.get(key) ?? '').trim()
    const password = String(data.get('password') ?? '')
    const result = signup
      ? await authClient.signUp.email({ email: value('email'), password, name: value('name'), businessName: value('businessName') })
      : await authClient.signIn.email({ email: value('email'), password })
    if (result.error) {
      setError(result.error.message ?? 'Something went wrong. Try again.')
      setPending(false)
      return
    }
    window.location.assign('/app')
  }

  return (
    <main className="mx-auto flex min-h-dvh max-w-sm flex-col justify-center gap-6 px-4 py-10">
      <Link href="/" aria-label="Vaani home">
        <Logo />
      </Link>
      <h1 className="text-2xl font-semibold tracking-tight">{signup ? 'Create your account' : 'Sign in'}</h1>
      <form onSubmit={submit} method="post" className="flex flex-col gap-4">
        {signup && (
          <>
            <Field label="Business name" name="businessName" required maxLength={120} autoComplete="organization" />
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
        <Link href={signup ? '/login' : '/signup'} className="text-primary hover:underline">
          {signup ? 'Sign in' : 'Create an account'}
        </Link>
      </p>
    </main>
  )
}

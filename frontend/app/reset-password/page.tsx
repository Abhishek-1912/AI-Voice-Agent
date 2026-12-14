import type { Metadata } from 'next'
import { ResetPasswordForm } from '@/components/auth/password-forms'

export const metadata: Metadata = { title: 'New password — UpliftCalls', robots: { index: false }, referrer: 'no-referrer' }

export default async function ResetPasswordPage({ searchParams }: { searchParams: Promise<{ token?: string; error?: string }> }) {
  const { token, error } = await searchParams
  return <ResetPasswordForm token={error ? '' : (token ?? '')} />
}

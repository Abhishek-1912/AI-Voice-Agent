import { AuthForm } from '@/components/auth/auth-form'
import { invitePath } from '@/lib/invite-path'

export default async function SignupPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  return <AuthForm mode="signup" invite={invitePath((await searchParams).next)} />
}

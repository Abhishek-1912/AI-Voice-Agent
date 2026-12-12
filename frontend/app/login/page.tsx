import { AuthForm } from '@/components/auth/auth-form'
import { invitePath } from '@/lib/invite-path'

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  return <AuthForm mode="login" invite={invitePath((await searchParams).next)} />
}

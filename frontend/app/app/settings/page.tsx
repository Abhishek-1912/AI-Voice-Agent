import { SameBusiness } from '@/components/workspace/same-business'
import Link from 'next/link'
import { Building2, ChevronRight, ShieldCheck, UsersRound, Wallet, Webhook } from 'lucide-react'
import { PageHeader } from '@/components/workspace/primitives'
import { can } from '@/lib/permissions'
import { requireWorkspace } from '@/lib/workspace'

export default async function SettingsPage() {
  const { id, role } = await requireWorkspace()
  const items = [
    { href: '/app/business', icon: Building2, title: 'Business info', body: 'Name, hours, address and prices' },
    { href: '/app/team', icon: UsersRound, title: 'Team', body: 'Invite people and set their roles' },
    { href: '/account', icon: ShieldCheck, title: 'Your account', body: 'Password and account deletion' },
    { href: '/app/leads', icon: Webhook, title: 'Enquiry link', body: 'Receive leads from your website' },
    ...(can(role, 'billing.view') ? [{ href: '/app/billing', icon: Wallet, title: 'Usage and billing', body: 'Minutes used each month' }] : []),
  ]
  return (
    <>
      <SameBusiness id={id} />
      <PageHeader title="Settings" description="Your business, team and account." />
      <ul className="grid gap-4 md:grid-cols-2">
        {items.map((item) => (
          <li key={item.title}>
            <Link href={item.href} className="flex items-center gap-4 rounded-2xl border border-border bg-card p-5 shadow-sm shadow-ink/5 transition-colors hover:border-primary">
              <span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-accent text-primary">
                <item.icon className="size-5" aria-hidden="true" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block font-bold">{item.title}</span>
                <span className="block text-sm text-muted-foreground">{item.body}</span>
              </span>
              <ChevronRight className="size-4 text-muted-foreground" aria-hidden="true" />
            </Link>
          </li>
        ))}
      </ul>
    </>
  )
}

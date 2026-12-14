'use client'

import Link from 'next/link'
import { switchOrganization } from '@/app/actions/team'
import { usePathname } from 'next/navigation'
import { BookOpen, Bot, Building2, CalendarCheck, LayoutDashboard, Megaphone, PhoneCall, Users, UsersRound, Wallet } from 'lucide-react'
import { Logo } from '@/components/logo'
import { authClient } from '@/lib/auth-client'
import { cn } from '@/lib/utils'

const nav = [
  { href: '/app', label: 'Overview', icon: LayoutDashboard },
  { href: '/app/business', label: 'Business info', icon: Building2 },
  { href: '/app/agents', label: 'AI employees', icon: Bot },
  { href: '/app/knowledge', label: 'Knowledge', icon: BookOpen },
  { href: '/app/calls', label: 'Calls', icon: PhoneCall },
  { href: '/app/appointments', label: 'Appointments', icon: CalendarCheck },
  { href: '/app/campaigns', label: 'Campaigns', icon: Megaphone },
  { href: '/app/leads', label: 'Leads', icon: Users },
  { href: '/app/team', label: 'Team', icon: UsersRound },
  { href: '/app/billing', label: 'Billing', icon: Wallet },
]

type Props = {
  workspaceId: number
  businessName: string
  userName: string
  organizations: { id: number; name: string }[]
  showBilling: boolean
}

export function AppSidebar({ workspaceId, businessName, userName, organizations, showBilling }: Props) {
  const pathname = usePathname()
  return (
    <aside className="flex shrink-0 flex-col bg-sidebar text-sidebar-foreground md:sticky md:top-0 md:h-dvh md:w-60">
      <div className="flex items-center justify-between px-4 py-4 md:px-5 md:py-5">
        <Link href="/" aria-label="Vaani home">
          <Logo inverted />
        </Link>
      </div>
      <div className="mx-4 mb-4 hidden rounded-lg border border-sidebar-border p-3 md:block">
        <p className="text-xs text-sidebar-foreground/70">Business</p>
        <p className="text-sm font-medium text-sidebar-accent-foreground">{businessName}</p>
      </div>
      {organizations.length > 1 && (
        <form action={switchOrganization} className="flex gap-2 px-4 pb-3">
          <select
            key={workspaceId}
            name="workspaceId"
            defaultValue={workspaceId}
            aria-label="Business"
            className="h-8 min-w-0 flex-1 rounded-lg border border-sidebar-border bg-sidebar px-2 text-sm"
          >
            {organizations.map((o) => (
              <option key={o.id} value={o.id}>
                {o.name}
              </option>
            ))}
          </select>
          <button type="submit" className="text-xs underline-offset-4 hover:underline">
            Switch
          </button>
        </form>
      )}
      <nav aria-label="Workspace" className="flex gap-1 overflow-x-auto px-3 pb-3 md:flex-col md:pb-0">
        {nav.filter((item) => showBilling || item.href !== '/app/billing').map((item) => {
          const active = item.href === '/app' ? pathname === '/app' : pathname.startsWith(item.href)
          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={active ? 'page' : undefined}
              className={cn(
                'flex shrink-0 items-center gap-3 rounded-lg px-3 py-2 text-sm transition-colors',
                active
                  ? 'bg-sidebar-accent text-sidebar-accent-foreground'
                  : 'hover:bg-sidebar-accent/60 hover:text-sidebar-accent-foreground',
              )}
            >
              <item.icon className={cn('size-4', active && 'text-sidebar-primary')} aria-hidden="true" />
              {item.label}
            </Link>
          )
        })}
      </nav>
      <div className="mt-auto border-t border-sidebar-border p-4">
        <p className="truncate text-sm text-sidebar-accent-foreground">{userName}</p>
        <Link href="/account" className="mr-3 text-xs underline-offset-4 hover:underline">
          Account
        </Link>
        <button
          type="button"
          onClick={async () => {
            await authClient.signOut()
            // A full load on purpose, so nothing from this account stays in memory.
            // eslint-disable-next-line @next/next/no-location-assign-relative-destination
            window.location.assign('/login')
          }}
          className="mt-1 text-xs text-sidebar-foreground/70 underline-offset-4 hover:underline"
        >
          Sign out
        </button>
      </div>
    </aside>
  )
}

'use client'

import Link from 'next/link'
import { Fragment } from 'react'
import { switchOrganization } from '@/app/actions/team'
import { usePathname } from 'next/navigation'
import { BarChart3, BookOpen, Bot, Building2, CalendarCheck, Contact, History, LifeBuoy, ListTodo, LayoutDashboard, Megaphone, MessageCircle, PhoneCall, Plug, Settings, Smartphone, Store, Users, UsersRound, Wallet, Workflow, PhoneOff } from 'lucide-react'
import { Logo } from '@/components/logo'
import { authClient } from '@/lib/auth-client'
import { ThemeToggle } from '@/components/theme-toggle'
import { Pending } from '@/components/workspace/pending'
import { cn } from '@/lib/utils'

const groups = [
  {
    label: 'Workspace',
    items: [
      { href: '/app', label: 'Overview', icon: LayoutDashboard },
      { href: '/app/agents', label: 'AI employees', icon: Bot },
      { href: '/app/knowledge', label: 'Knowledge', icon: BookOpen },
      { href: '/app/calls', label: 'Calls', icon: PhoneCall },
      { href: '/app/numbers', label: 'Phone numbers', icon: Smartphone },
      { href: '/app/appointments', label: 'Appointments', icon: CalendarCheck },
      { href: '/app/leads', label: 'Leads', icon: Users },
      { href: '/app/follow-ups', label: 'Follow-ups', icon: ListTodo },
      { href: '/app/whatsapp', label: 'WhatsApp', icon: MessageCircle },
      { href: '/app/do-not-call', label: 'Do Not Call', icon: PhoneOff },
      { href: '/app/campaigns', label: 'Campaigns', icon: Megaphone },
      { href: '/app/workflows', label: 'Workflows', icon: Workflow },
    ],
  },
  {
    label: 'Insights & tools',
    items: [
      { href: '/app/analytics', label: 'Analytics', icon: BarChart3 },
      { href: '/app/integrations', label: 'Integrations', icon: Plug },
      { href: '/app/crm', label: 'CRM', icon: Contact },
      { href: '/app/billing', label: 'Billing', icon: Wallet },
    ],
  },
  {
    label: 'Business',
    items: [
      { href: '/app/businesses', label: 'All businesses', icon: Store },
      { href: '/app/business', label: 'Business info', icon: Building2 },
      { href: '/app/team', label: 'Team', icon: UsersRound },
      { href: '/app/activity', label: 'Activity', icon: History },
      { href: '/app/settings', label: 'Settings', icon: Settings },
      { href: '/app/help', label: 'Help', icon: LifeBuoy },
    ],
  },
]

const initial = (name: string) => name.trim().charAt(0).toUpperCase() || '?'

type Props = {
  workspaceId: number
  businessName: string
  userName: string
  organizations: { id: number; name: string }[]
  showBilling: boolean
  showAdmin: boolean
  showActivity: boolean
}

export function AppSidebar({ workspaceId, businessName, userName, organizations, showBilling, showAdmin, showActivity }: Props) {
  const pathname = usePathname()
  return (
    <aside className="flex shrink-0 flex-col border-b border-sidebar-border bg-sidebar text-sidebar-foreground md:sticky md:top-0 md:h-dvh md:w-64 md:border-r md:border-b-0">
      <div className="flex items-center justify-between px-4 py-4 md:px-5 md:py-5">
        <Link href="/" aria-label="UpliftCalls home">
          <Logo />
        </Link>
      </div>
      <div className="mx-3 mb-4 hidden items-center gap-3 rounded-xl border border-sidebar-border p-3 md:flex">
        <span aria-hidden="true" className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-ink text-sm font-bold text-ink-foreground">
          {initial(businessName)}
        </span>
        <span className="min-w-0">
          <span className="block truncate text-sm font-semibold text-sidebar-accent-foreground">{businessName}</span>
          <span className="block text-xs">Business</span>
        </span>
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
      <nav aria-label="Workspace" className="flex gap-1 overflow-x-auto px-3 pb-3 md:min-h-0 md:flex-col md:gap-0.5 md:overflow-x-visible md:overflow-y-auto">
        {groups.map((group) => (
          <Fragment key={group.label}>
            <p className="hidden px-3 pt-3 pb-1.5 text-[10px] font-bold tracking-[0.14em] uppercase md:block">{group.label}</p>
            {group.items.filter((item) => (showBilling || item.href !== '/app/billing') && (showActivity || item.href !== '/app/activity')).map((item) => {
              const active = item.href === '/app' ? pathname === '/app' : pathname.startsWith(item.href)
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  aria-current={active ? 'page' : undefined}
                  className={cn(
                    'flex shrink-0 items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors',
                    active ? 'bg-sidebar-accent text-primary' : 'hover:bg-muted hover:text-sidebar-accent-foreground',
                  )}
                >
                  <item.icon className="size-4" aria-hidden="true" />
                  {item.label}
                  <Pending />
                </Link>
              )
            })}
          </Fragment>
        ))}
      </nav>
      <div className="relative mt-auto border-t border-sidebar-border p-4">
        <ThemeToggle className="absolute top-4 right-4" />
        <p className="mb-1 flex items-center gap-2.5 pr-11 text-sm font-semibold text-sidebar-accent-foreground">
          <span aria-hidden="true" className="flex size-8 shrink-0 items-center justify-center rounded-full bg-sidebar-accent text-xs text-primary">
            {initial(userName)}
          </span>
          <span className="truncate">{userName}</span>
        </p>
        <Link href="/account" className="mr-3 text-xs underline-offset-4 hover:underline">
          Account
        </Link>
        {showAdmin && (
          <Link href="/admin" className="mr-3 text-xs underline-offset-4 hover:underline">
            Admin
          </Link>
        )}
        <button
          type="button"
          onClick={async () => {
            await authClient.signOut()
            // A full load on purpose, so nothing from this account stays in memory.
            // eslint-disable-next-line @next/next/no-location-assign-relative-destination
            window.location.assign('/login')
          }}
          className="mt-1 text-xs underline-offset-4 hover:underline"
        >
          Sign out
        </button>
      </div>
    </aside>
  )
}

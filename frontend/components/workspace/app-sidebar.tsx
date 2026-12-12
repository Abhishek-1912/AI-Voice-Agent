'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { Bot, Building2, CalendarCheck, LayoutDashboard, Megaphone, PhoneCall, Users, Wallet } from 'lucide-react'
import { Logo } from '@/components/logo'
import { authClient } from '@/lib/auth-client'
import { cn } from '@/lib/utils'

const nav = [
  { href: '/app', label: 'Overview', icon: LayoutDashboard },
  { href: '/app/business', label: 'Business info', icon: Building2 },
  { href: '/app/agents', label: 'AI callers', icon: Bot },
  { href: '/app/calls', label: 'Calls', icon: PhoneCall },
  { href: '/app/appointments', label: 'Appointments', icon: CalendarCheck },
  { href: '/app/campaigns', label: 'Campaigns', icon: Megaphone },
  { href: '/app/leads', label: 'Leads', icon: Users },
  { href: '/app/billing', label: 'Billing', icon: Wallet },
]

export function AppSidebar({ businessName, userName }: { businessName: string; userName: string }) {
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
      <nav aria-label="Workspace" className="flex gap-1 overflow-x-auto px-3 pb-3 md:flex-col md:pb-0">
        {nav.map((item) => {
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
        <button
          type="button"
          onClick={async () => {
            await authClient.signOut()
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

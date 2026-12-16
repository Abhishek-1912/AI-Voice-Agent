'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { cn } from '@/lib/utils'

const links = [
  ['/admin', 'Overview'],
  ['/admin/businesses', 'Businesses'],
  ['/admin/users', 'Users'],
  ['/admin/calls', 'Calls'],
  ['/admin/usage', 'AI usage'],
  ['/admin/payments', 'Billing'],
  ['/admin/numbers', 'Phone numbers'],
  ['/admin/demos', 'Demo requests'],
  ['/admin/health', 'System health'],
  ['/admin/settings', 'Settings'],
  ['/admin/audit', 'Audit log'],
] as const

export function AdminNav() {
  const pathname = usePathname()
  return (
    <nav aria-label="Owner dashboard" className="flex gap-1.5 overflow-x-auto">
      {links.map(([href, label]) => {
        const active = href === '/admin' ? pathname === href : pathname.startsWith(href)
        return (
          <Link
            key={href}
            href={href}
            aria-current={active ? 'page' : undefined}
            className={cn(
              'shrink-0 rounded-full border px-3 py-1.5 text-sm',
              active ? 'border-primary bg-primary text-primary-foreground' : 'border-border text-muted-foreground hover:text-foreground',
            )}
          >
            {label}
          </Link>
        )
      })}
    </nav>
  )
}

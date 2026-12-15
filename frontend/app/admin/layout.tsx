import type { Metadata } from 'next'
import Link from 'next/link'
import { AdminNav } from '@/components/admin/nav'
import { Logo } from '@/components/logo'
import { requireProductOwner } from '@/lib/product-owner'

export const metadata: Metadata = { title: 'Owner — UpliftCalls', robots: { index: false } }

// Each page checks too: a layout is not run again when moving between its pages.
export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  await requireProductOwner()
  return (
    <main className="mx-auto flex min-h-dvh max-w-6xl flex-col gap-6 px-4 py-8 md:px-8">
      <div className="flex items-center justify-between gap-4">
        <Logo />
        <Link href="/app" className="text-sm text-primary hover:underline">
          Go to my business workspace
        </Link>
      </div>
      <AdminNav />
      {children}
    </main>
  )
}

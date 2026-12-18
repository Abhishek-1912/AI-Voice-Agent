import type { Metadata } from 'next'
import Link from 'next/link'
import { MessageScreen } from '@/components/message-screen'
import { buttonVariants } from '@/components/ui/button'
import { cn } from '@/lib/utils'

export const metadata: Metadata = { title: 'Page not found — UpliftCalls' }

export default function NotFound() {
  return (
    <main className="flex min-h-dvh flex-col">
      <MessageScreen title="Page not found" text="This page does not exist, or it was moved.">
        <Link href="/" className={cn(buttonVariants({ size: 'lg' }))}>
          Go to the home page
        </Link>
      </MessageScreen>
    </main>
  )
}

'use client'

import { MessageScreen } from '@/components/message-screen'
import { buttonVariants } from '@/components/ui/button'
import { cn } from '@/lib/utils'

// Only the reference number is shown. The error itself can hold private details, so it stays in the server log.
export function ErrorScreen({ error, retry, home }: { error: Error & { digest?: string }; retry: () => void; home: string }) {
  const reference = error.digest ? ` Reference: ${error.digest}` : ''
  return (
    <MessageScreen title="Something went wrong" text={`This page could not be loaded. Please try again in a moment.${reference}`}>
      <button type="button" onClick={() => retry()} className={cn(buttonVariants({ size: 'lg' }))}>
        Try again
      </button>
      {/* A full page load on purpose: it starts clean after a failure. */}
      <a href={home} className={cn(buttonVariants({ variant: 'outline', size: 'lg' }))}>
        Go back home
      </a>
    </MessageScreen>
  )
}

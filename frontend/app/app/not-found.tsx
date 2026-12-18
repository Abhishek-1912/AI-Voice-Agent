import Link from 'next/link'
import { MessageScreen } from '@/components/message-screen'
import { buttonVariants } from '@/components/ui/button'
import { cn } from '@/lib/utils'

export default function WorkspaceNotFound() {
  return (
    <MessageScreen title="Page not found" text="This item does not exist, or it belongs to another business.">
      <Link href="/app" className={cn(buttonVariants({ size: 'lg' }))}>
        Go to Overview
      </Link>
      <Link href="/app/help" className={cn(buttonVariants({ variant: 'outline', size: 'lg' }))}>
        Get help
      </Link>
    </MessageScreen>
  )
}

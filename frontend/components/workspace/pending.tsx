'use client'

import { useLinkStatus } from 'next/link'
import { Loader2 } from 'lucide-react'

/** Inside a link: a spinner while the page it leads to is being fetched. Nothing changes without JavaScript. */
export function Pending() {
  const { pending } = useLinkStatus()
  return pending ? <Loader2 className="ml-1 size-3.5 shrink-0 animate-spin" role="status" aria-label="Loading" /> : null
}

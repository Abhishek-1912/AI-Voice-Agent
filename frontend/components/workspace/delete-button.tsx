'use client'

import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { Button } from '@/components/ui/button'

/** Asks first, then deletes through one of the app's DELETE endpoints. */
export function DeleteButton({ url, label, confirmText, to }: { url: string; label: string; confirmText: string; to?: string }) {
  const router = useRouter()
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')

  async function remove() {
    if (!window.confirm(confirmText)) return
    setPending(true)
    setError('')
    const response = await fetch(url, { method: 'DELETE' }).catch(() => null)
    if (response?.ok && to) router.push(to)
    else if (response?.ok) router.refresh()
    else setError((await response?.json().catch(() => null))?.error ?? 'Could not delete. Try again.')
    setPending(false)
  }

  return (
    <span className="inline-flex items-center gap-2">
      <Button type="button" variant="ghost" size="sm" disabled={pending} onClick={remove}>
        {pending ? 'Deleting...' : label}
      </Button>
      {error && <span role="alert" className="text-xs text-destructive">{error}</span>}
    </span>
  )
}

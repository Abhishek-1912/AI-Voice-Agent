'use client'

import { Button } from '@/components/ui/button'

/** A submit button that asks first. */
export function ConfirmButton({ ask, children }: { ask: string; children: React.ReactNode }) {
  return (
    <Button type="submit" variant="outline" size="sm" onClick={(event) => !window.confirm(ask) && event.preventDefault()}>
      {children}
    </Button>
  )
}

'use client'

import { Moon, Sun } from 'lucide-react'
import { cn } from '@/lib/utils'

/** Turns dark mode on or off and remembers it on this device. The page applies it before it is drawn: see app/layout.tsx. */
export function ThemeToggle({ className }: { className?: string }) {
  return (
    <button
      type="button"
      aria-label="Turn dark mode on or off"
      title="Dark mode"
      onClick={() => {
        const dark = document.documentElement.classList.toggle('dark')
        try {
          localStorage.setItem('theme', dark ? 'dark' : 'light')
        } catch {
          // Storage can be blocked. The choice then lasts until the page is reloaded.
        }
      }}
      className={cn('flex size-9 shrink-0 items-center justify-center rounded-lg border border-border transition-colors hover:bg-muted', className)}
    >
      <Moon className="size-4 dark:hidden" aria-hidden="true" />
      <Sun className="hidden size-4 dark:block" aria-hidden="true" />
    </button>
  )
}

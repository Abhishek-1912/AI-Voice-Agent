import Link from 'next/link'
import { Button } from '@/components/ui/button'
import { PAGE_SIZE } from '@/lib/admin-paging'

/** A plain GET form, so a search has its own address. */
export function SearchBar({ q, placeholder, children }: { q: string; placeholder: string; children?: React.ReactNode }) {
  return (
    <form method="get" className="flex flex-wrap items-center gap-2">
      <input name="q" defaultValue={q} placeholder={placeholder} aria-label="Search" maxLength={100} className="h-10 w-64 rounded-lg border border-input bg-card px-3 text-sm" />
      {children}
      <Button type="submit" size="lg" variant="outline">
        Search
      </Button>
    </form>
  )
}

export function Pager({ path, params, page, total }: { path: string; params: Record<string, string>; page: number; total: number }) {
  const pages = Math.ceil(total / PAGE_SIZE)
  if (pages <= 1) return null
  const to = (n: number) => `${path}?${new URLSearchParams({ ...params, page: String(n) })}`
  return (
    <nav aria-label="Pages" className="flex items-center gap-4 text-sm">
      {page > 1 && <Link href={to(page - 1)} className="text-primary hover:underline">Previous</Link>}
      <span className="text-muted-foreground">
        Page {page} of {pages}
      </span>
      {page < pages && <Link href={to(page + 1)} className="text-primary hover:underline">Next</Link>}
    </nav>
  )
}

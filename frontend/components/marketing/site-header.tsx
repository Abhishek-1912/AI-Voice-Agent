import Link from 'next/link'
import { buttonVariants } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { Logo } from '@/components/logo'

const nav = [
  { href: '/#product', label: 'How it works' },
  { href: '/#industries', label: 'Who it is for' },
  { href: '/#languages', label: 'Languages' },
  { href: '/#pricing', label: 'Pricing' },
  { href: '/contact', label: 'Contact' },
]

export function SiteHeader() {
  return (
    <header className="sticky top-0 z-40 border-b border-border/70 bg-background/85 backdrop-blur">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4 md:px-6">
        <Link href="/" aria-label="Vaani home">
          <Logo />
        </Link>
        <nav aria-label="Primary" className="hidden items-center gap-7 md:flex">
          {nav.map((item) => (
            <a
              key={item.href}
              href={item.href}
              className="text-sm text-muted-foreground transition-colors hover:text-foreground"
            >
              {item.label}
            </a>
          ))}
        </nav>
        <div className="flex items-center gap-2">
          <Link href="/login" className={cn(buttonVariants({ variant: 'ghost', size: 'lg' }), 'hidden sm:inline-flex')}>
            Sign in
          </Link>
          <Link href="/#demo" className={cn(buttonVariants({ size: 'lg' }), 'px-4')}>
            Book a demo
          </Link>
        </div>
      </div>
    </header>
  )
}

import Link from 'next/link'
import { buttonVariants } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { Logo } from '@/components/logo'
import { ThemeToggle } from '@/components/theme-toggle'

const nav = [
  { href: '/#product', label: 'How it works' },
  { href: '/#industries', label: 'Who it is for' },
  { href: '/#languages', label: 'Languages' },
  { href: '/features', label: 'Features' },
  { href: '/pricing', label: 'Pricing' },
  { href: '/contact', label: 'Contact' },
]

export function SiteHeader() {
  return (
    <header className="sticky top-0 z-40 border-b border-border bg-card/90 backdrop-blur">
      <div className="mx-auto flex h-19 max-w-6xl items-center justify-between px-4 md:px-6">
        <Link href="/" aria-label="UpliftCalls home">
          <Logo />
        </Link>
        <nav aria-label="Primary" className="hidden items-center gap-7 md:flex">
          {nav.map((item) => (
            <a
              key={item.href}
              href={item.href}
              className="text-sm font-semibold text-muted-foreground transition-colors hover:text-primary"
            >
              {item.label}
            </a>
          ))}
        </nav>
        <div className="flex items-center gap-2">
          <ThemeToggle />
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

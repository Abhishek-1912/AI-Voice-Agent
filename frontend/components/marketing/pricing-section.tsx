import Link from 'next/link'
import { Check } from 'lucide-react'
import { buttonVariants } from '@/components/ui/button'
import { cn } from '@/lib/utils'

const plans = [
  {
    name: 'Early access',
    price: '₹0',
    cadence: 'platform fee',
    usage: '₹5 / connected min',
    credits: 'Pay as you use',
    features: ['AI callers in 3 languages', 'Test calls in the browser', 'Transcript and summary', 'Ready templates'],
    cta: 'Start free',
    href: '/signup',
    featured: false,
  },
  {
    name: 'Growth',
    price: 'Soon',
    cadence: 'monthly plan',
    usage: 'Lower rate',
    credits: 'Minutes included',
    features: ['Real phone numbers', 'Calling a customer list', 'Retries and calling hours', 'Result tracking'],
    cta: 'Book a demo',
    href: '#demo',
    featured: true,
  },
  {
    name: 'Enterprise',
    price: 'Custom',
    cadence: 'high volume',
    usage: 'Volume rate',
    credits: 'As agreed',
    features: ['Higher call volume', 'Help with setup', 'Custom needs', 'Priority support'],
    cta: 'Talk to us',
    href: '#demo',
    featured: false,
  },
]

const terms = [
  ['Connected calls only', 'No charge for unanswered or busy calls.'],
  ['Phone number', 'A separate monthly fee, told before you buy.'],
  ['Taxes', 'Prices exclude 18% GST.'],
  ['Spend control', 'Calls stop when your balance is zero.'],
  ['Early access', 'Phone calls and paid plans are not available yet.'],
  ['Price', 'Planned price, confirmed with you before you pay.'],
]

export function PricingSection() {
  return (
    <section id="pricing" className="mx-auto max-w-6xl px-4 py-20 md:px-6">
      <div className="flex max-w-2xl flex-col gap-4">
        <h2 className="text-3xl font-semibold tracking-tight text-balance md:text-4xl">Simple pricing.</h2>
        <p className="leading-relaxed text-muted-foreground">
          Usage, phone number and taxes are shown separately. You confirm the price before you pay anything.
        </p>
      </div>
      <div className="mt-10 grid gap-4 lg:grid-cols-3">
        {plans.map((p) => (
          <article
            key={p.name}
            className={cn(
              'flex flex-col gap-6 rounded-2xl border p-6',
              p.featured ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-card',
            )}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-semibold">{p.name}</h3>
              {p.featured && (
                <span className="rounded-full bg-signal px-2.5 py-0.5 text-xs font-medium text-signal-foreground">
                  Coming soon
                </span>
              )}
            </div>
            <div>
              <p className="text-4xl font-semibold tracking-tight">{p.price}</p>
              <p className={cn('text-sm', p.featured ? 'text-primary-foreground/75' : 'text-muted-foreground')}>{p.cadence}</p>
            </div>
            <dl className={cn('grid grid-cols-2 gap-3 rounded-lg p-3 font-mono text-xs', p.featured ? 'bg-primary-foreground/10' : 'bg-muted')}>
              <div>
                <dt className="opacity-60">Usage</dt>
                <dd>{p.usage}</dd>
              </div>
              <div>
                <dt className="opacity-60">Included</dt>
                <dd>{p.credits}</dd>
              </div>
            </dl>
            <ul className="flex flex-1 flex-col gap-2.5">
              {p.features.map((f) => (
                <li key={f} className="flex items-center gap-2.5 text-sm">
                  <Check className={cn('size-4', p.featured ? 'text-signal' : 'text-primary')} aria-hidden="true" />
                  {f}
                </li>
              ))}
            </ul>
            <Link
              href={p.href}
              className={cn(
                buttonVariants({ variant: p.featured ? 'secondary' : 'outline', size: 'lg' }),
                'h-10 w-full',
              )}
            >
              {p.cta}
            </Link>
          </article>
        ))}
      </div>
      <dl className="mt-10 grid gap-x-8 gap-y-5 border-t border-border pt-8 sm:grid-cols-2 lg:grid-cols-3">
        {terms.map(([k, v]) => (
          <div key={k} className="flex flex-col gap-1">
            <dt className="text-sm font-medium">{k}</dt>
            <dd className="text-sm leading-relaxed text-muted-foreground">{v}</dd>
          </div>
        ))}
      </dl>
    </section>
  )
}

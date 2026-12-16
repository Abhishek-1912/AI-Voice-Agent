import Link from 'next/link'
import { Check } from 'lucide-react'
import { buttonVariants } from '@/components/ui/button'
import { limitsFrom } from '@/lib/limits'
import { pricePerMinute, rupees, STANDARD_PRICE, WELCOME_PAISE } from '@/lib/money'
import { cn } from '@/lib/utils'

// The same limit the app enforces, so the website cannot say something else.
const dailyMinutes = limitsFrom(process.env).orgDailySeconds / 60
// The wallet's price too. With charging switched off (0) the site still names the standard one.
const minutePrice = rupees(pricePerMinute(null, process.env) || STANDARD_PRICE)

const plans = [
  {
    name: 'Early access',
    price: 'Free',
    cadence: 'to start',
    usage: `Up to ${dailyMinutes} min a day`,
    credits: `${rupees(WELCOME_PAISE)} credit, then ${minutePrice} a minute`,
    features: ['AI callers in 3 languages', 'Calls in the browser', 'Recording, transcript and summary', 'Ready templates'],
    cta: 'Start free',
    href: '/signup',
    featured: false,
  },
  {
    name: 'Phone calls',
    price: 'Soon',
    cadence: 'paid plans',
    usage: `Planned ${minutePrice} / min`,
    credits: 'Not on sale yet',
    features: ['Real phone numbers', 'Calling a customer list', 'Retries and calling hours', 'Result tracking'],
    cta: 'Book a demo',
    href: '#demo',
    featured: true,
  },
  {
    name: 'Enterprise',
    price: 'Custom',
    cadence: 'high volume',
    usage: 'To be agreed',
    credits: 'As agreed',
    features: ['Help with setup', 'Custom needs'],
    cta: 'Talk to us',
    href: '#demo',
    featured: false,
  },
]

const terms = [
  ['Today', 'Calls run in your browser. No phone rings yet.'],
  ['Calling credit', `A new business gets ${rupees(WELCOME_PAISE)} of free credit. Browser calls use it at ${minutePrice} a minute.`],
  ['Daily limit', `Each business can use up to ${dailyMinutes} minutes a day.`],
  ['Planned price', 'Confirmed with you before you ever pay.'],
  ['Taxes', 'Planned prices exclude 18% GST.'],
  ['Phone number', 'When phone calls start, a number will have a separate monthly fee.'],
]

export function PricingSection() {
  return (
    <section id="pricing" className="mx-auto max-w-6xl px-4 py-20 md:px-6">
      <div className="flex max-w-2xl flex-col gap-4">
        <h2 className="text-3xl font-semibold tracking-tight text-balance md:text-4xl">Simple pricing.</h2>
        <p className="leading-relaxed text-muted-foreground">
          Free to try today. You confirm any price before you pay.
        </p>
      </div>
      <div className="mt-10 grid gap-4 lg:grid-cols-3">
        {plans.map((p) => (
          <article
            key={p.name}
            className={cn(
              'flex flex-col gap-6 rounded-2xl border p-6',
              p.featured ? 'border-primary bg-card shadow-xl shadow-primary/10' : 'border-border bg-card',
            )}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-semibold">{p.name}</h3>
              {p.featured && (
                <span className="rounded-full bg-accent px-2.5 py-0.5 text-xs font-bold text-primary">
                  Coming soon
                </span>
              )}
            </div>
            <div>
              <p className="font-heading text-4xl font-extrabold tracking-tight">{p.price}</p>
              <p className="text-sm text-muted-foreground">{p.cadence}</p>
            </div>
            <dl className="grid grid-cols-2 gap-3 rounded-lg bg-muted p-3 font-mono text-xs">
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
                  <Check className="size-4 text-primary" aria-hidden="true" />
                  {f}
                </li>
              ))}
            </ul>
            <Link
              href={p.href}
              className={cn(
                buttonVariants({ variant: p.featured ? 'default' : 'outline', size: 'lg' }),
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

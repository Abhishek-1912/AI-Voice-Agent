'use client'

import { startTransition, useActionState } from 'react'
import { requestDemo, type DemoState } from '@/app/actions/demo'
import { CheckCircle2 } from 'lucide-react'
import { Button } from '@/components/ui/button'

const fieldClass =
  'h-11 w-full rounded-lg border border-input bg-card px-3 text-sm text-foreground outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/30'

export function DemoSection() {
  const [state, action, pending] = useActionState<DemoState, FormData>(requestDemo, { ok: false })

  return (
    <section id="demo" className="mx-auto max-w-6xl px-4 py-20 md:px-6">
      <div className="grid gap-10 rounded-2xl bg-primary p-6 text-primary-foreground md:p-12 lg:grid-cols-2">
        <div className="flex flex-col gap-4">
          <h2 className="text-3xl font-semibold tracking-tight text-balance md:text-4xl">
            Want an AI caller for your business?
          </h2>
          <p className="leading-relaxed text-primary-foreground/80">
            Tell us about your business. We are taking early-access requests.
          </p>
        </div>

        {state.ok ? (
          <div role="status" className="flex flex-col items-start justify-center gap-3 rounded-xl bg-card p-6 text-card-foreground">
            <CheckCircle2 className="size-6 text-primary" aria-hidden="true" />
            <p className="text-lg font-semibold">Thanks, we have your request. We will contact you.</p>
          </div>
        ) : (
          <form
            // Submitting this way keeps what was typed when the server rejects something.
            onSubmit={(e) => {
              e.preventDefault()
              const data = new FormData(e.currentTarget)
              startTransition(() => action(data))
            }}
            className="flex flex-col gap-4 rounded-xl bg-card p-6 text-card-foreground">
            <input type="text" name="website" tabIndex={-1} autoComplete="off" aria-hidden="true" className="hidden" />
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="flex flex-col gap-1.5 text-sm font-medium">
                Full name
                <input required name="name" autoComplete="name" className={fieldClass} />
              </label>
              <label className="flex flex-col gap-1.5 text-sm font-medium">
                Work email
                <input required type="email" name="email" autoComplete="email" className={fieldClass} />
              </label>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="flex flex-col gap-1.5 text-sm font-medium">
                Business name
                <input required name="company" autoComplete="organization" className={fieldClass} />
              </label>
              <label className="flex flex-col gap-1.5 text-sm font-medium">
                Calls in a month
                <select name="volume" className={fieldClass} defaultValue="">
                  <option value="" disabled>
                    Select
                  </option>
                  <option>Under 500</option>
                  <option>500 – 2,000</option>
                  <option>2,000 – 10,000</option>
                  <option>10,000+</option>
                </select>
              </label>
            </div>
            <label className="flex flex-col gap-1.5 text-sm font-medium">
              Phone number
              <input required type="tel" name="phone" autoComplete="tel" className={fieldClass} />
            </label>
            <label className="flex items-start gap-2.5 text-xs leading-relaxed text-muted-foreground">
              <input required type="checkbox" name="consent" className="mt-0.5 size-4 accent-primary" />
              I agree to be contacted about UpliftCalls by email or phone, as described in the privacy notice. I can withdraw
              consent at any time.
            </label>
            {state.error && (
              <p role="alert" className="text-sm text-destructive">
                {state.error}
              </p>
            )}
            <Button type="submit" size="lg" disabled={pending} className="h-11 text-base">
              {pending ? 'Sending...' : 'Book a demo'}
            </Button>
          </form>
        )}
      </div>
    </section>
  )
}

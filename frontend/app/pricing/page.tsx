import type { Metadata } from 'next'
import { PricingSection } from '@/components/marketing/pricing-section'
import { SiteFooter } from '@/components/marketing/site-footer'
import { SiteHeader } from '@/components/marketing/site-header'

export const metadata: Metadata = { title: 'Pricing — UpliftCalls' }

export default function PricingPage() {
  return (
    <>
      <SiteHeader />
      <main>
        <PricingSection />
      </main>
      <SiteFooter />
    </>
  )
}

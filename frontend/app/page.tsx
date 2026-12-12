import { SiteHeader } from '@/components/marketing/site-header'
import { Hero } from '@/components/marketing/hero'
import { ProductSection } from '@/components/marketing/product-section'
import { IndustriesSection } from '@/components/marketing/industries-section'
import { LanguagesSection } from '@/components/marketing/languages-section'
import { PricingSection } from '@/components/marketing/pricing-section'
import { TrustSection } from '@/components/marketing/trust-section'
import { DemoSection } from '@/components/marketing/demo-section'
import { SiteFooter } from '@/components/marketing/site-footer'

export default function HomePage() {
  return (
    <>
      <SiteHeader />
      <main>
        <Hero />
        <ProductSection />
        <IndustriesSection />
        <LanguagesSection />
        <PricingSection />
        <TrustSection />
        <DemoSection />
      </main>
      <SiteFooter />
    </>
  )
}

import { SiteHeader } from '@/components/marketing/site-header'
import { Hero } from '@/components/marketing/hero'
import { CallJourney } from '@/components/marketing/call-journey'
import { CapabilitiesSection } from '@/components/marketing/capabilities-section'
import { IntegrationsSection } from '@/components/marketing/integrations-section'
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
        <CallJourney />
        <CapabilitiesSection />
        <ProductSection />
        <IndustriesSection />
        <LanguagesSection />
        <IntegrationsSection />
        <PricingSection />
        <TrustSection />
        <DemoSection />
      </main>
      <SiteFooter />
    </>
  )
}

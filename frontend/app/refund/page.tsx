import type { Metadata } from 'next'
import { LegalPage } from '@/components/marketing/legal-page'
import { publicPrices } from '@/lib/public-prices'

export const metadata: Metadata = { title: 'Refund policy — UpliftCalls' }


const sectionsFor = (credit: string, price: string) => [
  {
    heading: 'Today',
    body: `A new business gets ${credit} of free calling credit, and calls use the wallet at ${price} a minute. Free credit is not paid money and is not refunded. The rules below apply to money you add.`,
  },
  {
    heading: 'Unused balance',
    body: 'If you close your account, unused paid balance is refunded to the original payment method.',
  },
  {
    heading: 'Used minutes',
    body: 'Minutes already used on connected calls are not refunded.',
  },
  {
    heading: 'Wrong charges',
    body: 'If you think you were charged by mistake, tell us. If it was our error, we return the amount.',
  },
  {
    heading: 'Phone number fee',
    body: 'The monthly number fee is not refunded for a month that has started.',
  },
]

export default async function RefundPage() {
  const { credit, price } = await publicPrices()
  const sections = sectionsFor(credit, price)
  return <LegalPage title="Refund policy" sections={sections} />
}

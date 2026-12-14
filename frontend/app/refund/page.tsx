import type { Metadata } from 'next'
import { LegalPage } from '@/components/marketing/legal-page'

export const metadata: Metadata = { title: 'Refund policy — UpliftCalls' }

const sections = [
  {
    heading: 'Today',
    body: 'Nothing is charged during early access. The rules below apply once paid plans start.',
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

export default function RefundPage() {
  return <LegalPage title="Refund policy" sections={sections} />
}

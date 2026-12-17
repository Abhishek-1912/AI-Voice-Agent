// The price and free credit the public pages state: the same ones the app charges.
import 'server-only'
import { connection } from 'next/server'
import { pricePerMinute, rupees, STANDARD_PRICE, welcomePaise } from '@/lib/money'
import { platformEnv } from '@/lib/platform-settings'

export async function publicPrices() {
  // Read when the page is asked for, never at build time.
  await connection()
  const env = await platformEnv()
  // With charging switched off (0) the site still names the standard price.
  return { credit: rupees(welcomePaise(env)), price: rupees(pricePerMinute(null, env) || STANDARD_PRICE) }
}

'use server'

import { log } from '@/lib/log'
import { and, count, eq, gt, sql } from 'drizzle-orm'
import { db } from '@/lib/db'
import { demoRequests } from '@/lib/db/schema'
import { indianMobile } from '@/lib/leads-import'

export type DemoState = { ok: boolean; error?: string }

// Public: anyone on the website can call this, so everything is checked and limited here.
export async function requestDemo(_prev: DemoState, form: FormData): Promise<DemoState> {
  const get = (key: string, max: number) => String(form.get(key) ?? '').trim().slice(0, max)
  // Hidden field that people never see; only bots fill it.
  if (get('website', 10)) return { ok: true }

  const name = get('name', 120)
  const email = get('email', 200)
  const business = get('company', 160)
  const phone = indianMobile(get('phone', 24))
  if (!name || !business) return { ok: false, error: 'Fill in your name and business name.' }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { ok: false, error: 'Enter a valid email address.' }
  if (!phone) return { ok: false, error: 'Enter a 10-digit mobile number.' }
  if (!form.get('consent')) return { ok: false, error: 'Tick the box so we can contact you.' }

  try {
    const lastHour = gt(demoRequests.createdAt, sql`now() - interval '1 hour'`)
    const [repeat] = await db.select({ n: count() }).from(demoRequests).where(and(lastHour, eq(demoRequests.phone, phone)))
    if (repeat.n > 0) return { ok: true }
    const [recent] = await db.select({ n: count() }).from(demoRequests).where(lastHour)
    if (recent.n >= 50) return { ok: false, error: 'Too many requests right now. Please try again later.' }

    await db.insert(demoRequests).values({ name, email, business, phone, volume: get('volume', 40) })
    return { ok: true }
  } catch (e) {
    log('error', 'demo.request_failed', { error: e })
    return { ok: false, error: 'Could not send. Please try again.' }
  }
}

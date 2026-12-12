// Pure, so tests can load it with plain Node. These limits protect the speech and AI bill.
export type Limits = {
  maxCallSeconds: number
  orgConcurrent: number
  totalConcurrent: number
  orgDailySeconds: number
  totalDailySeconds: number
  orgDailyCalls: number
}

/**
 * What each plan allows: calls at once, and minutes a day. The two are separate settings. The servers' own limit,
 * TOTAL_MAX_CONCURRENT, still applies to everyone together, so no plan can get more than the servers carry.
 *
 * The paid plans are not on sale. Their minutes are placeholders (enough for every line once) until prices are set.
 * A business can also be given its own numbers, which is how Enterprise is agreed.
 */
export const PLANS = {
  free: { concurrent: 6, dailyMinutes: 60 },
  growth: { concurrent: 10, dailyMinutes: 100 },
  professional: { concurrent: 25, dailyMinutes: 250 },
  enterprise: { concurrent: 25, dailyMinutes: 250 },
}

/** The shortest call worth starting. */
const MIN_CALL_SECONDS = 30

export function limitsFrom(
  env: Record<string, string | undefined>,
  business?: { plan?: string | null; maxConcurrent: number | null; dailyMinutes: number | null },
): Limits {
  const number = (name: string, fallback: number) => {
    const value = Number(env[name] || NaN)
    return Number.isInteger(value) && value >= 0 ? value : fallback
  }
  const plan = business?.plan && Object.hasOwn(PLANS, business.plan) ? (business.plan as keyof typeof PLANS) : 'free'
  // ORG_MAX_CONCURRENT and ORG_DAILY_MINUTES are the older names for the free plan's settings.
  const older = (name: string, fallback: number) => (plan === 'free' ? number(name, fallback) : fallback)
  const setting = (name: string, fallback: number) => number(`PLAN_${plan.toUpperCase()}_${name}`, fallback)
  return {
    maxCallSeconds: number('MAX_CALL_SECONDS', 600),
    orgConcurrent: business?.maxConcurrent ?? setting('CONCURRENCY', older('ORG_MAX_CONCURRENT', PLANS[plan].concurrent)),
    totalConcurrent: number('TOTAL_MAX_CONCURRENT', 8),
    orgDailySeconds: (business?.dailyMinutes ?? setting('DAILY_MINUTES', older('ORG_DAILY_MINUTES', PLANS[plan].dailyMinutes))) * 60,
    totalDailySeconds: number('TOTAL_DAILY_MINUTES', 300) * 60,
    orgDailyCalls: number('ORG_DAILY_CALLS', 100),
  }
}

/** Seconds include the full length of calls still running, so they cannot be used twice. */
export type Use = { orgActive: number; totalActive: number; orgSeconds: number; totalSeconds: number; orgCalls: number }

export function decide(limits: Limits, use: Use): { ok: true; maxSeconds: number } | { ok: false; error: string } {
  const no = (error: string) => ({ ok: false as const, error })
  if (use.orgActive >= limits.orgConcurrent)
    return no(`Your business already has ${limits.orgConcurrent} calls running. End one and try again.`)
  if (use.totalActive >= limits.totalConcurrent) return no('All lines are busy. Try again in a few minutes.')
  if (use.orgCalls >= limits.orgDailyCalls) return no('You reached the number of calls allowed today.')
  const left = Math.min(limits.orgDailySeconds - use.orgSeconds, limits.totalDailySeconds - use.totalSeconds)
  if (left < MIN_CALL_SECONDS) return no('Today’s free call minutes are used up. Try again tomorrow.')
  return { ok: true, maxSeconds: Math.min(limits.maxCallSeconds, left) }
}

// Pure, so tests can load it with plain Node. These limits protect the speech and AI bill.
export type Limits = {
  maxCallSeconds: number
  orgConcurrent: number
  totalConcurrent: number
  orgDailySeconds: number
  totalDailySeconds: number
  orgDailyCalls: number
  /** Calls of one business still waiting for audio. They cost no minutes, so few are allowed to hold lines. */
  orgConnecting: number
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
    orgConnecting: number('ORG_MAX_CONNECTING', 2),
  }
}

/** Seconds include the full length of calls still running, so they cannot be used twice. */
export type Use = {
  orgConnecting: number
  orgActive: number
  totalActive: number
  orgSeconds: number
  totalSeconds: number
  orgCalls: number
  /** Seconds the wallet can still pay for, after the calls already running. Null when calls are not charged. */
  walletSeconds?: number | null
}

/** Which limit refused. The server_ ones protect our servers and bill, and are the operator's to raise. */
export type Limit = 'business_connecting' | 'business_lines' | 'business_calls' | 'business_minutes' | 'business_wallet' | 'server_lines' | 'server_minutes'

export function decide(limits: Limits, use: Use): { ok: true; maxSeconds: number } | { ok: false; error: string; limit: Limit } {
  const no = (limit: Limit, error: string) => ({ ok: false as const, error, limit })
  if (use.orgActive >= limits.orgConcurrent)
    return no('business_lines', `Your business already has ${limits.orgConcurrent} calls running. End one and try again.`)
  if (use.orgConnecting >= limits.orgConnecting)
    return no('business_connecting', 'Your other calls are still connecting. Try again in a moment.')
  if (use.totalActive >= limits.totalConcurrent) return no('server_lines', 'All lines are busy. Try again in a few minutes.')
  if (use.orgCalls >= limits.orgDailyCalls) return no('business_calls', 'You reached the number of calls allowed today.')
  const mine = limits.orgDailySeconds - use.orgSeconds
  if (mine < MIN_CALL_SECONDS) return no('business_minutes', 'Today’s call minutes are used up. Try again tomorrow.')
  const paid = use.walletSeconds ?? Infinity
  if (paid < MIN_CALL_SECONDS) return no('business_wallet', 'Your wallet balance is too low for a call. Please ask us to add money.')
  const ours = limits.totalDailySeconds - use.totalSeconds
  if (ours < MIN_CALL_SECONDS)
    return no('server_minutes', 'Calling is paused for today: the service has reached its safety limit. Please try again tomorrow.')
  return { ok: true, maxSeconds: Math.min(limits.maxCallSeconds, mine, ours, paid) }
}

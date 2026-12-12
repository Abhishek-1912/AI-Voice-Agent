// Pure, so tests can load it with plain Node. These limits protect the speech and AI bill.
export type Limits = {
  maxCallSeconds: number
  orgConcurrent: number
  totalConcurrent: number
  orgDailySeconds: number
  totalDailySeconds: number
  orgDailyCalls: number
}

/** The shortest call worth starting. */
const MIN_CALL_SECONDS = 30

export function limitsFrom(
  env: Record<string, string | undefined>,
  business?: { maxConcurrent: number | null; dailyMinutes: number | null },
): Limits {
  const number = (name: string, fallback: number) => {
    const value = Number(env[name] || NaN)
    return Number.isInteger(value) && value >= 0 ? value : fallback
  }
  return {
    maxCallSeconds: number('MAX_CALL_SECONDS', 600),
    orgConcurrent: business?.maxConcurrent ?? number('ORG_MAX_CONCURRENT', 2),
    totalConcurrent: number('TOTAL_MAX_CONCURRENT', 5),
    orgDailySeconds: (business?.dailyMinutes ?? number('ORG_DAILY_MINUTES', 60)) * 60,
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

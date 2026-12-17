// Pure, so tests can load it with plain Node. When a number may be called, and how often.
import { clockTime, weekDays } from './hours.ts'

/**
 * Minutes after midnight in India, and how many calls one number may get. `closedDays` has bit i set for a weekday with no
 * calling (Monday first, so Sunday is bit 6) and `holidays` lists dates ("2026-12-25") with no calling. Both are optional:
 * a business that never chose any calls on every day.
 */
export type Settings = { from: number; to: number; perDay: number; perWeek: number; closedDays?: number; holidays?: string[] }

export const MAX_HOLIDAYS = 60
/** Six bits: a business can skip some days, never all seven. */
export const MAX_CLOSED_DAYS = 126

export const DEFAULTS: Settings = { from: 600, to: 1140, perDay: 1, perWeek: 3 }
/** The widest a business can set. Cautious, and not yet confirmed by a lawyer. The database enforces the same. */
export const CEILING = { from: 540, to: 1260, perDay: 3, perWeek: 10 }

const india = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })

export function minuteInIndia(now: Date) {
  const [hours, minutes] = india.format(now).split(':').map(Number)
  return hours * 60 + minutes
}

const INDIA_OFFSET_MS = 19_800_000 // 5 hours 30 minutes, with no daylight saving

/** The weekday (Monday is 0) and the date ("2026-12-25") it is in India at this moment. */
export function indiaToday(now: Date) {
  const t = new Date(now.getTime() + INDIA_OFFSET_MS)
  return { weekday: (t.getUTCDay() + 6) % 7, date: t.toISOString().slice(0, 10) }
}

const isDate = (value: unknown): value is string => {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const made = new Date(`${value}T00:00:00Z`)
  return !Number.isNaN(made.getTime()) && made.toISOString().slice(0, 10) === value
}

export function settingsProblem(s: Settings): string | null {
  if (![s.from, s.to, s.perDay, s.perWeek].every(Number.isInteger)) return 'Fill in all four fields.'
  if (s.from < CEILING.from || s.to > CEILING.to) return `Calling hours must be within ${clockTime(CEILING.from)} and ${clockTime(CEILING.to)}.`
  if (s.from >= s.to) return 'The start time must be before the end time.'
  if (s.perDay < 1 || s.perDay > CEILING.perDay) return `Calls per day must be 1 to ${CEILING.perDay}.`
  if (s.perWeek < s.perDay || s.perWeek > CEILING.perWeek) return `Calls in 7 days must be at least the daily number and at most ${CEILING.perWeek}.`
  const closedDays = s.closedDays ?? 0
  if (!Number.isInteger(closedDays) || closedDays < 0 || closedDays > MAX_CLOSED_DAYS) return 'Choose which days to call on. At least one day must stay open.'
  const holidays = s.holidays ?? []
  if (!Array.isArray(holidays) || !holidays.every(isDate)) return 'Write each holiday as a real date, like 2026-12-25.'
  if (holidays.length > MAX_HOLIDAYS) return `You can list at most ${MAX_HOLIDAYS} holidays.`
  return null
}

/** Why this number may not be called now, or null. `made` counts earlier attempts: today (India) and the last 7 days. */
export function problemWith(s: Settings, now: Date, made: { today: number; week: number }): string | null {
  const { weekday, date } = indiaToday(now)
  if ((s.closedDays ?? 0) & (1 << weekday)) return `Calls are not made on ${weekDays[weekday]}s.`
  if (s.holidays?.includes(date)) return `Calls are not made on ${date}, a holiday you listed.`
  const minute = minuteInIndia(now)
  if (minute < s.from || minute >= s.to) return `Calls are allowed only between ${clockTime(s.from)} and ${clockTime(s.to)}.`
  if (made.today >= s.perDay) return 'This number has already been called as often as allowed today.'
  if (made.week >= s.perWeek) return 'This number has already been called as often as allowed in 7 days.'
  return null
}

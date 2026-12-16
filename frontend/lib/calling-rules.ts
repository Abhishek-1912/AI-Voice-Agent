// Pure, so tests can load it with plain Node. When a number may be called, and how often.
import { clockTime } from './hours.ts'

/** Minutes after midnight in India, and how many calls one number may get. */
export type Settings = { from: number; to: number; perDay: number; perWeek: number }

export const DEFAULTS: Settings = { from: 600, to: 1140, perDay: 1, perWeek: 3 }
/** The widest a business can set. Cautious, and not yet confirmed by a lawyer. The database enforces the same. */
export const CEILING = { from: 540, to: 1260, perDay: 3, perWeek: 10 }

const india = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })

export function minuteInIndia(now: Date) {
  const [hours, minutes] = india.format(now).split(':').map(Number)
  return hours * 60 + minutes
}

export function settingsProblem(s: Settings): string | null {
  if (![s.from, s.to, s.perDay, s.perWeek].every(Number.isInteger)) return 'Fill in all four fields.'
  if (s.from < CEILING.from || s.to > CEILING.to) return `Calling hours must be within ${clockTime(CEILING.from)} and ${clockTime(CEILING.to)}.`
  if (s.from >= s.to) return 'The start time must be before the end time.'
  if (s.perDay < 1 || s.perDay > CEILING.perDay) return `Calls per day must be 1 to ${CEILING.perDay}.`
  if (s.perWeek < s.perDay || s.perWeek > CEILING.perWeek) return `Calls in 7 days must be at least the daily number and at most ${CEILING.perWeek}.`
  return null
}

/** Why this number may not be called now, or null. `made` counts earlier attempts: today (India) and the last 7 days. */
export function problemWith(s: Settings, now: Date, made: { today: number; week: number }): string | null {
  const minute = minuteInIndia(now)
  if (minute < s.from || minute >= s.to) return `Calls are allowed only between ${clockTime(s.from)} and ${clockTime(s.to)}.`
  if (made.today >= s.perDay) return 'This number has already been called as often as allowed today.'
  if (made.week >= s.perWeek) return 'This number has already been called as often as allowed in 7 days.'
  return null
}

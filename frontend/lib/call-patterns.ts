// Pure, so tests can load it with plain Node. What a business's real calls say about when people ring and who rings again.
import { phoneKey } from './suppression.ts'

export type PatternCall = { startedAt: Date; phone: string; contact: string }
/** Opening hours as the business sets them: minutes after midnight, and bit i set when day i (Monday first) is closed. */
export type OpeningHours = { opens: number; closes: number; closedDays: number }

const INDIA_OFFSET_MS = 19_800_000 // 5 hours 30 minutes, with no daylight saving
export const REPEAT_LIST_SIZE = 5

/** The hour, minute of the day and weekday (Monday = 0) of a moment, in India. */
function indiaTime(at: Date) {
  const t = new Date(at.getTime() + INDIA_OFFSET_MS)
  return { hour: t.getUTCHours(), minute: t.getUTCHours() * 60 + t.getUTCMinutes(), weekday: (t.getUTCDay() + 6) % 7 }
}

/** Whether the business was closed at that moment: a closed day, before opening, or from closing time on. */
export function isAfterHours(at: Date, hours: OpeningHours) {
  const { minute, weekday } = indiaTime(at)
  return Boolean(hours.closedDays & (1 << weekday)) || minute < hours.opens || minute >= hours.closes
}

export function patternsOf(calls: PatternCall[], hours: OpeningHours) {
  const byHour = Array.from({ length: 24 }, () => 0)
  let afterHours = 0
  const people = new Map<string, { contact: string; at: number; calls: number }>()
  for (const call of calls) {
    byHour[indiaTime(call.startedAt).hour]++
    if (isAfterHours(call.startedAt, hours)) afterHours++
    const key = phoneKey(call.phone)
    if (!key) continue
    const seen = people.get(key)
    const at = call.startedAt.getTime()
    if (!seen) people.set(key, { contact: call.contact, at, calls: 1 })
    else {
      seen.calls++
      // The newest name for the number is the one shown.
      if (at >= seen.at) Object.assign(seen, { contact: call.contact, at })
    }
  }
  const top = Math.max(...byHour)
  const repeat = [...people.entries()]
    .filter(([, p]) => p.calls >= 2)
    .map(([phone, p]) => ({ phone, contact: p.contact, calls: p.calls }))
    .sort((a, b) => b.calls - a.calls || a.contact.localeCompare(b.contact))
    .slice(0, REPEAT_LIST_SIZE)
  return {
    total: calls.length,
    afterHours,
    byHour,
    busiest: top > 0 ? { hour: byHour.indexOf(top), calls: top } : null,
    repeat,
  }
}

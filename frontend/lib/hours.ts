/** Minutes after midnight as "9:00 AM". */
export function clockTime(minute: number) {
  const hour = Math.floor(minute / 60)
  return `${hour % 12 || 12}:${String(minute % 60).padStart(2, '0')} ${hour < 12 ? 'AM' : 'PM'}`
}

/** Minutes after midnight as "09:00", for time inputs. */
export function timeValue(minute: number) {
  return `${String(Math.floor(minute / 60)).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}`
}

/** Monday first: day i is closed when bit i of closedDays is set. */
export const weekDays = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']

export function closedDayNames(closedDays: number) {
  return weekDays.filter((_, i) => closedDays & (1 << i))
}

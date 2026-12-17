import { clockTime } from '@/lib/hours'

/** Bars for the 24 hours of the day in India. Plain HTML, so no chart library is sent to the browser. */
export function HoursChart({ byHour, opens, closes }: { byHour: number[]; opens: number; closes: number }) {
  const max = Math.max(...byHour, 1)
  return (
    <ol aria-label="Calls by hour of the day" className="flex h-40 items-end gap-1 p-5">
      {byHour.map((calls, hour) => {
        const open = hour * 60 + 59 >= opens && hour * 60 < closes
        return (
          <li key={hour} className="flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1" title={`${clockTime(hour * 60)}: ${calls} call${calls === 1 ? '' : 's'}`}>
            <span
              aria-hidden="true"
              className={`w-full rounded-t-sm ${open ? 'bg-primary' : 'bg-muted-foreground'}`}
              style={{ height: `${Math.max((calls / max) * 100, 2)}%`, opacity: calls ? 1 : 0.15 }}
            />
            <span className="text-[10px] text-muted-foreground">{hour % 6 === 0 ? hour : ''}</span>
          </li>
        )
      })}
    </ol>
  )
}

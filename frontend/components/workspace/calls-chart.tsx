/** Bars for the last 7 days. Plain HTML, so no chart library is sent to the browser. */
export function CallsChart({ days }: { days: { day: string; calls: number }[] }) {
  const max = Math.max(...days.map((d) => d.calls), 1)
  return (
    <ol aria-label="Calls in the last 7 days" className="flex h-48 items-end gap-3 p-5">
      {days.map((d) => (
        <li key={d.day} className="flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-2">
          <span className="font-mono text-xs text-muted-foreground">{d.calls}</span>
          <span
            aria-hidden="true"
            className="w-full max-w-12 rounded-t-md bg-primary"
            style={{ height: `${Math.max((d.calls / max) * 100, 2)}%`, opacity: d.calls ? 1 : 0.15 }}
          />
          <span className="text-xs text-muted-foreground">{d.day}</span>
        </li>
      ))}
    </ol>
  )
}

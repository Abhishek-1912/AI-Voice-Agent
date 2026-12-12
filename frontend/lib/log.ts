// One JSON object per line. Log ids and counts, never names, phone numbers or what was said.
type Level = 'info' | 'warn' | 'error'

/** A database error carries the values being saved after "params:"; they are customer data. */
const errorText = (error: unknown) =>
  (error instanceof Error ? error.message : String(error)).split('\nparams:')[0].slice(0, 500)

export function logLine(level: Level, event: string, fields: Record<string, unknown> = {}) {
  const { error, ...rest } = fields
  return JSON.stringify({ time: new Date().toISOString(), level, service: 'web', event, ...rest, ...(error !== undefined && { error: errorText(error) }) })
}

export function log(level: Level, event: string, fields?: Record<string, unknown>) {
  ;(level === 'error' ? process.stderr : process.stdout).write(logLine(level, event, fields) + '\n')
}

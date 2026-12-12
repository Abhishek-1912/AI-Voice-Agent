// Pure, so tests can load it with plain Node. The database check in db/migrations uses the same list.
export const callStates = ['CREATED', 'QUEUED', 'RINGING', 'ACTIVE', 'COMPLETED', 'FAILED', 'CANCELLED'] as const
export type CallState = (typeof callStates)[number]

/** States that hold a line. QUEUED and telephone ringing arrive with phone calls; a browser call is RINGING until audio connects. */
export const activeStates = ['CREATED', 'QUEUED', 'RINGING', 'ACTIVE'] as const

export const isFinished = (state: string) => state === 'COMPLETED' || state === 'FAILED' || state === 'CANCELLED'

/** The word shown on the Calls page. */
export function statusFor(state: CallState) {
  return {
    CREATED: 'Starting',
    QUEUED: 'Waiting',
    RINGING: 'Connecting',
    ACTIVE: 'Live',
    COMPLETED: 'Completed',
    FAILED: 'Failed',
    CANCELLED: 'Cancelled',
  }[state]
}

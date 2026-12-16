// Pure, so the browser can use it too. The database has the same list (migration 026).
export const callResults = ['Interested', 'Not interested', 'Call back', 'Booked', 'Wrong number', 'No answer'] as const
export type CallResult = (typeof callResults)[number]

/** The only place sign-in may send someone besides the app: their invitation. */
export const invitePath = (next: unknown) => (typeof next === 'string' && /^\/invite\/[A-Za-z0-9_-]{20,100}$/.test(next) ? next : undefined)

// Next.js runs this once when the server starts, and calls onRequestError for unhandled errors.
export async function register() {
  // Kept in another file so the Edge build does not see Node-only code.
  if (process.env.NEXT_RUNTIME === 'nodejs') await (await import('./instrumentation-node')).checkSettings()
}

export async function onRequestError(error: unknown, request: { path: string; method: string }) {
  if (process.env.NEXT_RUNTIME !== 'nodejs') return
  const { log } = await import('@/lib/log')
  // Invitation, webhook and calendar addresses contain secrets.
  const path = request.path.split('?')[0].replace(/^(\/invite\/|\/api\/webhook\/leads\/|\/api\/calendar\/)[^/]+/, '$1…')
  log('error', 'request.failed', { path, method: request.method, error })
}

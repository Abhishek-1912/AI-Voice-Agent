import { and, eq } from 'drizzle-orm'
import { db } from '@/lib/db'
import { calls } from '@/lib/db/schema'
import { requireWorkspace } from '@/lib/workspace'

const VOICE_URL = process.env.VOICE_SERVICE_URL ?? 'http://127.0.0.1:8766'
const fail = (error: string, status: number) => Response.json({ error }, { status })

/** Plays a call's audio, only to the business that owns the call. */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const workspace = await requireWorkspace()
  const id = Number((await params).id)
  if (!Number.isInteger(id) || id <= 0) return fail('No recording', 404)
  const [call] = await db
    .select({ sessionId: calls.sessionId, deletedAt: calls.recordingDeletedAt })
    .from(calls)
    .where(and(eq(calls.id, id), eq(calls.workspaceId, workspace.id)))
  if (!call?.sessionId || call.deletedAt) return fail('No recording', 404)

  const headers: Record<string, string> = { 'X-Voice-Secret': process.env.VOICE_SERVICE_SECRET ?? '' }
  const range = request.headers.get('range')
  if (range) headers.Range = range
  try {
    const response = await fetch(`${VOICE_URL}/live/recording/${encodeURIComponent(call.sessionId)}`, { headers, redirect: 'manual' })
    // In object storage: send the browser there with a link that expires.
    const link = response.status === 302 && response.headers.get('location')
    if (link) return new Response(null, { status: 302, headers: { Location: link, 'Cache-Control': 'private, no-store' } })
    if (!response.ok) return fail('No recording', 404)
    const out = new Headers({ 'Cache-Control': 'private, no-store' })
    for (const name of ['content-type', 'content-length', 'content-range', 'accept-ranges']) {
      const value = response.headers.get(name)
      if (value) out.set(name, value)
    }
    return new Response(response.body, { status: response.status, headers: out })
  } catch {
    return fail('The voice service is not running', 503)
  }
}

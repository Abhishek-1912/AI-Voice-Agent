import { and, count, eq, gt, isNull, or, sql } from 'drizzle-orm'
import { db } from '@/lib/db'
import { leads, workspaces } from '@/lib/db/schema'
import { indianMobile } from '@/lib/leads-import'

const reply = (body: object, status: number) => Response.json(body, { status })

// Websites and tools send new enquiries here. The long key in the link is the password.
export async function POST(request: Request, { params }: { params: Promise<{ key: string }> }) {
  const { key } = await params
  if (!/^[0-9a-f]{32}$/.test(key)) return reply({ error: 'Unknown link' }, 404)
  // The current link, or the one before it while that is still allowed.
  const link = or(eq(workspaces.webhookKey, key), and(eq(workspaces.webhookKeyPrevious, key), gt(workspaces.webhookPreviousExpiresAt, sql`now()`)))
  const [workspace] = await db.select({ id: workspaces.id }).from(workspaces).where(and(link, isNull(workspaces.deletionRequestedAt)))
  if (!workspace) return reply({ error: 'Unknown link' }, 404)

  const raw = await request.text()
  if (raw.length > 10_000) return reply({ error: 'Too large' }, 413)
  let data: Record<string, unknown>
  try {
    data = request.headers.get('content-type')?.includes('application/x-www-form-urlencoded')
      ? Object.fromEntries(new URLSearchParams(raw))
      : JSON.parse(raw)
  } catch {
    return reply({ error: 'Send JSON or form fields' }, 400)
  }
  const get = (field: string, max: number) => String(data?.[field] ?? '').trim().slice(0, max)

  const name = get('name', 120)
  const phone = indianMobile(get('phone', 24))
  if (!name) return reply({ error: 'name is required' }, 400)
  if (!phone) return reply({ error: 'phone must be a 10-digit mobile number' }, 400)

  const [recent] = await db
    .select({ n: count() })
    .from(leads)
    .where(and(eq(leads.workspaceId, workspace.id), gt(leads.createdAt, sql`now() - interval '1 hour'`)))
  if (recent.n >= 2000) return reply({ error: 'Too many enquiries this hour' }, 429)

  const added = await db
    .insert(leads)
    .values({
      workspaceId: workspace.id,
      name,
      phone,
      source: get('source', 60) || 'Webhook',
      interest: get('interest', 120) || null,
      consent: ['yes', 'verified', 'true'].includes(get('consent', 10).toLowerCase()) ? 'Verified' : 'Missing',
    })
    .onConflictDoNothing()
    .returning({ id: leads.id })

  return added.length ? reply({ added: true }, 201) : reply({ added: false, reason: 'This number is already a lead' }, 200)
}

import { and, count, eq, gt, isNull, or, sql } from 'drizzle-orm'
import { addLeads, type NewLead } from '@/lib/consent'
import { todayInIndia, WORDING_MAX } from '@/lib/consent-rules'
import { db, pool } from '@/lib/db'
import { leads, workspaces } from '@/lib/db/schema'
import { queueNewLeads } from '@/lib/instant-leads'
import { indianMobile } from '@/lib/leads-import'
import { log } from '@/lib/log'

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

  // "Verified" needs the words the person saw. A bare "yes" is not evidence, so the lead is saved without consent.
  const saidYes = ['yes', 'verified', 'true'].includes(get('consent', 10).toLowerCase())
  const wording = get('consent_text', WORDING_MAX)
  const lead = { name, phone, source: get('source', 60) || 'Webhook', interest: get('interest', 120) || null }
  const row: NewLead =
    saidYes && wording
      ? { ...lead, status: 'Verified', evidence: { method: 'website_form', wording, obtainedOn: todayInIndia() } }
      : { ...lead, status: 'Missing' }
  const added = await addLeads(pool, { workspaceId: workspace.id, userId: null, role: 'member' }, [row], 'webhook')

  if (!added.length) return reply({ added: false, reason: 'This number is already a lead' }, 200)
  // TEST MODE: a business that turned on "call new leads right away" gets the lead queued. A failure here never loses the lead.
  await queueNewLeads(pool, workspace.id, added).catch((error) => log('error', 'instant_leads.not_queued', { workspaceId: workspace.id, reason: (error as Error).name }))
  const note = saidYes && !wording ? { note: 'Saved without consent. Also send consent_text: the words the person agreed to.' } : {}
  return reply({ added: true, ...note }, 201)
}

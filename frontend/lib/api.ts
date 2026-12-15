import 'server-only'
import { record } from '@/lib/activity'
import type { Deleted } from '@/lib/deletion'
import { can } from '@/lib/permissions'
import { requireWorkspace } from '@/lib/workspace'

export const fail = (error: string, status: number) => Response.json({ error }, { status })

/** A DELETE endpoint for one of the signed-in business's own rows. */
export function deleteRoute(remove: (workspaceId: number, id: number) => Promise<Deleted>, action: string) {
  return async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
    const workspace = await requireWorkspace()
    if (!can(workspace.role, 'data.delete')) return fail('Only an owner or admin can delete this.', 403)
    const id = Number((await params).id)
    if (!Number.isInteger(id) || id <= 0) return fail('Not found', 404)
    const result = await remove(workspace.id, id)
    if (result === 'missing') return fail('Not found', 404)
    if (result === 'busy') return fail('A call is still running. End it first.', 409)
    if (result === 'not-archived') return fail('Archive it first.', 409)
    await record(workspace.id, workspace.userId, action)
    return Response.json({ deleted: true })
  }
}

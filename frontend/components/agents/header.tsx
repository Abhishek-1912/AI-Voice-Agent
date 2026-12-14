// The state of an AI employee and what can be done to it, shown above every tab.
import Link from 'next/link'
import { copyAgentAction, moveAction, publishAction } from '@/app/actions/agents'
import { Button } from '@/components/ui/button'
import { ActionForm } from '@/components/workspace/action-form'
import { DeleteButton } from '@/components/workspace/delete-button'
import { OrgField } from '@/components/workspace/org-field'
import { Badge } from '@/components/workspace/primitives'
import { changedSections } from '@/lib/agents/config'
import type { Agent, Version } from '@/lib/agents/queries'

export const statusBadges = {
  draft: ['Draft', 'muted'],
  published: ['Live', 'primary'],
  paused: ['Paused', 'signal'],
  archived: ['Archived', 'muted'],
} as const

export function StatusBadge({ status }: { status: string }) {
  const [label, tone] = statusBadges[status as keyof typeof statusBadges]
  return <Badge tone={tone}>{label}</Badge>
}

const moveLabels = { pause: 'Pause', resume: 'Resume', archive: 'Archive', restore: 'Restore' }

export function AgentHeader({
  org,
  agent,
  live,
  publishes,
  deletes,
  copyTo,
}: {
  org: number
  agent: Agent
  live?: Version
  publishes: boolean
  deletes: boolean
  copyTo: { id: number; name: string }[]
}) {
  const changed = live ? changedSections(live.config, agent.draft) : []
  const unpublished = live ? changed.length > 0 : true
  const moves = (
    { draft: ['archive'], published: ['pause', 'archive'], paused: ['resume', 'archive'], archived: ['restore'] } as const
  )[agent.status as keyof typeof statusBadges]

  return (
    <header className="flex flex-col gap-4 border-b border-border pb-6">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-semibold tracking-tight break-words">{agent.draft.name}</h1>
        <StatusBadge status={agent.status} />
        {live && <span className="text-sm text-muted-foreground">{agent.status === 'published' ? `Version ${live.number} answers calls` : `Last published: version ${live.number}`}</span>}
        {agent.status === 'published' && (
          <Link href={`/app/agents/${agent.id}?tab=test`} className="text-sm text-primary hover:underline">Test it</Link>
        )}
        {live && unpublished && <Badge tone="signal">Unpublished changes</Badge>}
      </div>
      {agent.draft.role && <p className="text-sm text-muted-foreground">{agent.draft.role}</p>}
      {publishes && (
        <div className="flex flex-wrap items-start gap-3">
          {moves.map((move) => (
            <ActionForm key={move} action={moveAction} className="flex flex-wrap items-center gap-2">
              <input type="hidden" name="id" value={agent.id} />
              <input type="hidden" name="move" value={move} />
              <OrgField id={org} />
              <Button type="submit" variant="outline">
                {moveLabels[move]}
              </Button>
            </ActionForm>
          ))}
          {agent.status === 'archived' && deletes && (
            <DeleteButton
              url={`/api/ai-callers/${agent.id}`}
              to="/app/agents"
              label="Delete for ever"
              confirmText={`Delete "${agent.draft.name}" and its versions? Past calls stay. This cannot be undone.`}
            />
          )}
        </div>
      )}
      {publishes && agent.status !== 'archived' && unpublished && (
        <details className="rounded-xl border border-border bg-card">
          <summary className="cursor-pointer px-5 py-3.5 text-sm font-semibold text-primary">{live ? 'Publish your changes' : 'Publish'}</summary>
          <ActionForm action={publishAction} className="flex flex-col items-start gap-3 border-t border-border p-5">
            <input type="hidden" name="id" value={agent.id} />
            <input type="hidden" name="revision" value={agent.draftRevision} />
            <OrgField id={org} />
            {changed.length > 0 && (
              <div className="text-sm">
                <p className="text-muted-foreground">What changed:</p>
                <ul className="list-disc pl-5">
                  {changed.map((label) => (
                    <li key={label}>{label}</li>
                  ))}
                </ul>
              </div>
            )}
            <label className="flex w-full max-w-md flex-col gap-1.5 text-sm">
              <span className="text-muted-foreground">Note for this version (optional)</span>
              <input name="note" maxLength={200} className="h-10 rounded-lg border border-input bg-card px-3 text-sm" />
            </label>
            <Button type="submit" size="lg">
              Publish
            </Button>
          </ActionForm>
        </details>
      )}
      {copyTo.length > 0 && (
        <details className="rounded-xl border border-border bg-card">
          <summary className="cursor-pointer px-5 py-3.5 text-sm font-semibold text-primary">Copy to another business</summary>
          <ActionForm action={copyAgentAction} className="flex flex-col items-start gap-3 border-t border-border p-5 text-sm">
            <input type="hidden" name="id" value={agent.id} />
            <OrgField id={org} />
            <p className="text-muted-foreground">Makes a draft there with these settings. Knowledge items and the person who is emailed are not copied.</p>
            <select name="to" aria-label="Business" className="h-10 rounded-lg border border-input bg-card px-3 text-sm">
              {copyTo.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
            <Button type="submit" variant="outline">
              Copy
            </Button>
          </ActionForm>
        </details>
      )}
    </header>
  )
}

import { connection } from 'next/server'
import { knowledgeAction } from '@/app/actions/knowledge'
import { ConfirmButton } from '@/components/agents/confirm-button'
import { TextArea } from '@/components/agents/text-area'
import { Button } from '@/components/ui/button'
import { ActionForm } from '@/components/workspace/action-form'
import { Field } from '@/components/workspace/form-fields'
import { OrgField } from '@/components/workspace/org-field'
import { Badge, PageHeader, Panel } from '@/components/workspace/primitives'
import { SameBusiness } from '@/components/workspace/same-business'
import { kinds, listItems, type Item } from '@/lib/agents/knowledge'
import { listAgents } from '@/lib/agents/queries'
import { pool } from '@/lib/db'
import { can } from '@/lib/permissions'
import { requireWorkspace } from '@/lib/workspace'

function ItemForm({ org, item }: { org: number; item?: Item }) {
  return (
    <ActionForm action={knowledgeAction} clearWhenSaved={!item} className="grid gap-4 p-5">
      <input type="hidden" name="do" value={item ? 'save' : 'new'} />
      {item && <input type="hidden" name="id" value={item.id} />}
      <OrgField id={org} />
      <label className="flex flex-col gap-1.5 text-sm">
        <span className="text-muted-foreground">Kind</span>
        <select name="kind" defaultValue={item?.kind ?? 'note'} className="h-10 rounded-lg border border-input bg-card px-3 text-sm">
          {Object.entries(kinds).map(([id, label]) => (
            <option key={id} value={id}>
              {label}
            </option>
          ))}
        </select>
      </label>
      <Field label="Title or question" name="title" required maxLength={160} defaultValue={item?.title} />
      <TextArea label="Text or answer" name="content" rows={4} maxLength={4000} required defaultValue={item?.content} />
      <div>
        <Button type="submit">{item ? 'Save' : 'Add to library'}</Button>
      </div>
    </ActionForm>
  )
}

export default async function KnowledgePage({ searchParams }: { searchParams: Promise<{ q?: string | string[] }> }) {
  await connection()
  const { role, id: org } = await requireWorkspace()
  const [items, agents] = await Promise.all([listItems(pool, org), listAgents(org, false)])
  const edit = can(role, 'callers.edit')
  const asked = (await searchParams).q
  const query = (typeof asked === 'string' ? asked : '').trim()
  const found = query ? items.filter((item) => `${item.title}\n${item.content}`.toLocaleLowerCase().includes(query.toLocaleLowerCase())) : items

  return (
    <>
      <SameBusiness id={org} />
      <PageHeader
        title="Knowledge"
        description="Notes and answers your AI employees can use. Tick them on an employee's Knowledge tab, then publish."
      />
      {edit && (
        <Panel title="Add to the library">
          <ItemForm org={org} />
        </Panel>
      )}
      <Panel title="Library">
        {items.length > 0 && (
          <form className="flex gap-2 border-b border-border p-4" role="search">
            <input
              type="search"
              name="q"
              defaultValue={query}
              aria-label="Search the library"
              placeholder="Search titles and text"
              className="h-10 w-full max-w-sm rounded-lg border border-input bg-card px-3 text-sm"
            />
            <Button type="submit" variant="outline" size="lg">
              Search
            </Button>
          </form>
        )}
        {!found.length && <p className="p-5 text-sm text-muted-foreground">{items.length ? 'Nothing matches.' : 'Nothing here yet.'}</p>}
        <ul className="divide-y divide-border">
          {found.map((item) => {
            const users = agents.filter((a) => a.draft.knowledgeIds?.includes(item.id))
            return (
              <li key={item.id} className="flex flex-col gap-2 p-5 text-sm">
                <div className="flex flex-wrap items-center gap-2">
                  <strong className="font-medium break-words">{item.title}</strong>
                  <Badge tone="muted">{kinds[item.kind]}</Badge>
                  <span className="text-muted-foreground">{`${item.title.length + item.content.length} characters`}</span>
                </div>
                <p className="whitespace-pre-wrap break-words">{item.content}</p>
                <p className="text-xs text-muted-foreground">{users.length ? `Used by ${users.map((a) => a.draft.name).join(', ')}` : 'Not used yet.'}</p>
                {edit && (
                  <>
                    <details>
                      <summary className="cursor-pointer text-primary">Edit</summary>
                      <ItemForm org={org} item={item} />
                    </details>
                    <ActionForm action={knowledgeAction} className="flex flex-wrap items-center gap-3">
                      <input type="hidden" name="do" value="delete" />
                      <input type="hidden" name="id" value={item.id} />
                      <OrgField id={org} />
                      <ConfirmButton ask={`Delete "${item.title}"? Published employees keep it until you publish them again.`}>Delete</ConfirmButton>
                    </ActionForm>
                  </>
                )}
              </li>
            )
          })}
        </ul>
      </Panel>
    </>
  )
}

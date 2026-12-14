import Link from 'next/link'
import { buttonVariants } from '@/components/ui/button'
import { CallerForm } from '@/components/workspace/caller-form'
import { DeleteButton } from '@/components/workspace/delete-button'
import { PageHeader, Panel } from '@/components/workspace/primitives'
import { TestCall } from '@/components/workspace/test-call'
import { getAiCallers } from '@/lib/db/queries'
import { can } from '@/lib/permissions'
import { templates, type TemplateKey } from '@/lib/templates'
import { cn } from '@/lib/utils'
import { requireWorkspace } from '@/lib/workspace'
import { SameBusiness } from '@/components/workspace/same-business'

export default async function AiCallersPage({ searchParams }: { searchParams: Promise<{ template?: string }> }) {
  const { role, id: org } = await requireWorkspace()
  const edit = can(role, 'callers.edit')
  const callers = await getAiCallers()
  const { template } = await searchParams
  const key: TemplateKey = template && Object.hasOwn(templates, template) ? (template as TemplateKey) : 'general'

  return (
    <>
      <SameBusiness id={org} />
      <PageHeader title="AI callers" description="Write what each AI caller should say and do." />
      {callers.map((c) => (
        <Panel
          key={c.id}
          title={c.name}
          action={
            can(role, 'data.delete') && (
              <DeleteButton
                url={`/api/ai-callers/${c.id}`}
                label="Delete"
                confirmText={`Delete the AI caller "${c.name}"? Past calls stay. This cannot be undone.`}
              />
            )
          }
        >
          <fieldset disabled={!edit}>
            <CallerForm org={org} values={c} />
          </fieldset>
          <TestCall callerId={c.id} />
        </Panel>
      ))}
      {edit && (
      <Panel title="New AI caller">
        <div className="flex flex-wrap gap-2 px-5 pt-5">
          <span className="self-center text-sm text-muted-foreground">Start from:</span>
          {Object.entries(templates).map(([k, t]) => (
            <Link
              key={k}
              href={`/app/agents?template=${k}`}
              scroll={false}
              className={cn(buttonVariants({ variant: k === key ? 'default' : 'outline', size: 'sm' }))}
            >
              {t.label}
            </Link>
          ))}
        </div>
        <CallerForm key={`${key}-${callers.length}`} org={org} values={templates[key]} />
      </Panel>
      )}
    </>
  )
}

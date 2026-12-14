import Link from 'next/link'
import { redirect } from 'next/navigation'
import { NewAgentForm } from '@/components/agents/new-form'
import { buttonVariants } from '@/components/ui/button'
import { PageHeader, Panel } from '@/components/workspace/primitives'
import { SameBusiness } from '@/components/workspace/same-business'
import { can } from '@/lib/permissions'
import { templates, type TemplateKey } from '@/lib/templates'
import { cn } from '@/lib/utils'
import { requireWorkspace } from '@/lib/workspace'

export default async function NewAgentPage({ searchParams }: { searchParams: Promise<{ template?: string }> }) {
  const { role, id: org } = await requireWorkspace()
  if (!can(role, 'callers.edit')) redirect('/app/agents')
  const { template } = await searchParams
  const key: TemplateKey = template && Object.hasOwn(templates, template) ? (template as TemplateKey) : 'general'

  return (
    <>
      <SameBusiness id={org} />
      <PageHeader title="New AI employee" description="Pick a starting point. You can change everything later." />
      <Panel title="1. Start from">
        <div className="flex flex-wrap gap-2 p-5">
          {Object.entries(templates).map(([k, t]) => (
            <Link key={k} href={`/app/agents/new?template=${k}`} scroll={false} className={cn(buttonVariants({ variant: k === key ? 'default' : 'outline', size: 'sm' }))}>
              {t.label}
            </Link>
          ))}
        </div>
      </Panel>
      <Panel title="2. Name and language">
        <NewAgentForm key={key} org={org} template={key} name={templates[key].name} role={templates[key].role} />
      </Panel>
    </>
  )
}

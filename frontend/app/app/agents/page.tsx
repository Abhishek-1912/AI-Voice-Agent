import Link from 'next/link'
import { buttonVariants } from '@/components/ui/button'
import { CallerForm } from '@/components/workspace/caller-form'
import { PageHeader, Panel } from '@/components/workspace/primitives'
import { TestCall } from '@/components/workspace/test-call'
import { getAiCallers } from '@/lib/db/queries'
import { templates, type TemplateKey } from '@/lib/templates'
import { cn } from '@/lib/utils'

export default async function AiCallersPage({ searchParams }: { searchParams: Promise<{ template?: string }> }) {
  const callers = await getAiCallers()
  const { template } = await searchParams
  const key: TemplateKey = template && Object.hasOwn(templates, template) ? (template as TemplateKey) : 'general'

  return (
    <>
      <PageHeader title="AI callers" description="Write what each AI caller should say and do." />
      {callers.map((c) => (
        <Panel key={c.id} title={c.name}>
          <CallerForm values={c} />
          <TestCall callerId={c.id} />
        </Panel>
      ))}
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
        <CallerForm key={`${key}-${callers.length}`} values={templates[key]} />
      </Panel>
    </>
  )
}

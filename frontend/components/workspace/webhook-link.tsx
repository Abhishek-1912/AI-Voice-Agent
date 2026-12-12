import { headers } from 'next/headers'
import { eq } from 'drizzle-orm'
import { Panel } from '@/components/workspace/primitives'
import { db } from '@/lib/db'
import { workspaces } from '@/lib/db/schema'
import { requireWorkspace } from '@/lib/workspace'

export async function WebhookLink() {
  const { id } = await requireWorkspace()
  const [{ key }] = await db.select({ key: workspaces.webhookKey }).from(workspaces).where(eq(workspaces.id, id))
  const host = (await headers()).get('host') ?? 'localhost:3000'
  const scheme = /^(localhost|127\.)/.test(host) ? 'http' : 'https'

  return (
    <Panel title="Get enquiries automatically">
      <div className="flex flex-col gap-2 p-5 text-sm">
        <p className="text-muted-foreground">
          Your website, Pabbly or Zapier can send new enquiries to this link with name and phone. Optional: interest,
          source, consent (yes).
        </p>
        <code className="break-all rounded-lg bg-muted px-3 py-2 font-mono text-xs select-all">
          {`${scheme}://${host}/api/webhook/leads/${key}`}
        </code>
        <p className="text-xs text-muted-foreground">
          Keep this link private. It works only on this computer until the product is online.
        </p>
      </div>
    </Panel>
  )
}

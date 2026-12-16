import { headers } from 'next/headers'
import { eq } from 'drizzle-orm'
import { rotateWebhook } from '@/app/actions/workspace'
import { Button } from '@/components/ui/button'
import { ActionForm } from '@/components/workspace/action-form'
import { OrgField } from '@/components/workspace/org-field'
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
          source, consent (yes) and consent_text (the words the person agreed to; without it the lead is saved without consent).
        </p>
        <code className="break-all rounded-lg bg-muted px-3 py-2 font-mono text-xs select-all">
          {`${scheme}://${host}/api/webhook/leads/${key}`}
        </code>
        <p className="text-xs text-muted-foreground">
          Keep this link private. It works only on this computer until the product is online.
        </p>
        <p className="pt-2 text-muted-foreground">Change the link if someone who should not have it may have seen it.</p>
        <div className="flex flex-wrap gap-3">
          {[
            { keep: '24', label: 'New link, keep the old one for 24 hours' },
            { keep: '0', label: 'New link, stop the old one now' },
          ].map((choice) => (
            <ActionForm key={choice.keep} action={rotateWebhook} className="flex flex-wrap items-center gap-2">
              <OrgField id={id} />
              <input type="hidden" name="keep" value={choice.keep} />
              <Button type="submit" variant="outline" size="sm">
                {choice.label}
              </Button>
            </ActionForm>
          ))}
        </div>
      </div>
    </Panel>
  )
}

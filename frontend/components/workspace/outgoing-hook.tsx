import { eq } from 'drizzle-orm'
import { saveOutgoingHook, testOutgoingHook } from '@/app/actions/workspace'
import { Button } from '@/components/ui/button'
import { ActionForm } from '@/components/workspace/action-form'
import { OrgField } from '@/components/workspace/org-field'
import { Panel } from '@/components/workspace/primitives'
import { db } from '@/lib/db'
import { outgoingHooks } from '@/lib/db/schema'

/** For owners and admins only: it shows the signing secret. */
export async function OutgoingHook({ id }: { id: number }) {
  const [hook] = await db.select().from(outgoingHooks).where(eq(outgoingHooks.workspaceId, id))
  const when = hook?.lastSentAt?.toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' })
  return (
    <Panel title="Send data to your other tools">
      <div className="flex flex-col gap-3 p-5 text-sm">
        <p className="text-muted-foreground">
          We send each new lead, booked appointment and finished call to this address. Use a Zapier, Make or Pabbly
          webhook link to fill a Google Sheet or a CRM. A list uploaded at once is not sent, and call words never are.
        </p>
        <ActionForm action={saveOutgoingHook} className="flex flex-col items-start gap-2">
          <OrgField id={id} />
          <label className="flex w-full flex-col gap-1.5">
            <span className="font-medium">Web address (leave empty to stop)</span>
            <input name="url" type="text" inputMode="url" defaultValue={hook?.url ?? ''} placeholder="https://" className="h-10 w-full rounded-lg border border-input bg-card px-3 text-sm" />
          </label>
          <Button type="submit" size="lg">
            Save
          </Button>
        </ActionForm>
        {hook && (
          <>
            <ActionForm action={testOutgoingHook} className="flex flex-wrap items-center gap-2">
              <OrgField id={id} />
              <Button type="submit" variant="outline" size="sm">
                Send test
              </Button>
            </ActionForm>
            <p role="status">
              {!when ? 'Nothing has been sent to this address yet.' : hook.lastOk ? `Last message delivered on ${when}.` : `Last message failed on ${when}: ${hook.lastNote}.`}
            </p>
            <p className="text-muted-foreground">
              Signing secret, to check a message came from us (header x-upliftcalls-signature):
            </p>
            <code className="break-all rounded-lg bg-muted px-3 py-2 font-mono text-xs select-all">{hook.secret}</code>
          </>
        )}
      </div>
    </Panel>
  )
}

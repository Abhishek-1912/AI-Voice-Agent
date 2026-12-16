import Link from 'next/link'
import { connection } from 'next/server'
import { askForNumber, withdrawNumberRequest } from '@/app/actions/numbers'
import { Button } from '@/components/ui/button'
import { ActionForm } from '@/components/workspace/action-form'
import { OrgField } from '@/components/workspace/org-field'
import { Badge, PageHeader, Panel } from '@/components/workspace/primitives'
import { SameBusiness } from '@/components/workspace/same-business'
import { TestCall } from '@/components/workspace/test-call'
import { channelAgent } from '@/lib/agents/channels'
import { pool } from '@/lib/db'
import { can } from '@/lib/permissions'
import { formatNumber } from '@/lib/phone-number'
import { numberOf, statusNames } from '@/lib/phone-numbers'
import { requireWorkspace } from '@/lib/workspace'

export default async function NumbersPage() {
  await connection()
  const workspace = await requireWorkspace()
  const row = await numberOf(workspace.id)
  const agentId = row?.status === 'active' ? await channelAgent(pool, workspace.id, 'phone') : undefined
  const mayAsk = can(workspace.role, 'business.edit')

  return (
    <>
      <SameBusiness id={workspace.id} />
      <PageHeader
        title="Phone numbers"
        description="A number your customers can call. Your AI employee answers it and each call is saved in Calls and paid from your wallet."
      />
      <Panel title="Your number">
        <div className="flex flex-col items-start gap-4 p-5 text-sm">
          {!row && (
            <>
              <p className="text-muted-foreground">You have no number yet. Ask for one and we will give you one.</p>
              {mayAsk ? (
                <ActionForm action={askForNumber}>
                  <OrgField id={workspace.id} />
                  <Button type="submit" size="lg">
                    Ask for a number
                  </Button>
                </ActionForm>
              ) : (
                <p className="text-muted-foreground">Only an owner or admin can ask for a number.</p>
              )}
            </>
          )}
          {row && (
            <>
              <div className="flex flex-wrap items-center gap-3">
                <span className="text-3xl font-semibold">{row.number ? formatNumber(row.number) : 'Not given yet'}</span>
                <Badge tone={row.status === 'active' ? 'primary' : row.status === 'paused' ? 'danger' : 'signal'}>{statusNames[row.status]}</Badge>
              </div>
              {row.status === 'requested' && (
                <>
                  <p className="text-muted-foreground">We have your request. The number shows here as soon as we give it to you.</p>
                  {mayAsk && (
                    <ActionForm action={withdrawNumberRequest}>
                      <OrgField id={workspace.id} />
                      <Button type="submit" variant="outline">
                        Cancel the request
                      </Button>
                    </ActionForm>
                  )}
                </>
              )}
              {row.status === 'paused' && <p className="text-muted-foreground">This number is not taking calls now. Contact us to start it again.</p>}
              {row.status === 'active' && (
                <p className="text-muted-foreground">
                  {agentId === undefined ? (
                    <>
                      No AI employee answers it yet. Open an AI employee, go to its Channels tab and choose <strong>Answer the phone number</strong>. Until then, callers are refused.
                    </>
                  ) : (
                    <>
                      Callers reach the AI employee you chose on its <Link href={`/app/agents/${agentId}?tab=channels`} className="text-primary hover:underline">Channels tab</Link>.
                    </>
                  )}
                </p>
              )}
            </>
          )}
        </div>
      </Panel>
      {row?.status === 'active' && agentId !== undefined && row.number && (
        <Panel title="Try it: a practice call (TEST MODE)">
          <p className="px-5 pt-5 pb-3 text-sm text-muted-foreground">
            No phone company is connected yet, so real phones cannot call this number. This button plays a caller from your browser and works exactly as a phone call will: the AI answers, the call is saved. It is free: nothing is taken from your wallet. The minutes still count towards your daily limit.
          </p>
          <TestCall key={row.number} number={row.number} />
        </Panel>
      )}
      <Panel title="About real phone calls">
        <p className="p-5 text-sm text-muted-foreground">
          Real calls from phones start when we connect a phone company. Your number and its settings stay the same then.
        </p>
      </Panel>
    </>
  )
}

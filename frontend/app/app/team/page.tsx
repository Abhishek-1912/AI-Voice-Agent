import { connection } from 'next/server'
import { cancelInvitation, changeRole, inviteMember, removeFromTeam } from '@/app/actions/team'
import { Button } from '@/components/ui/button'
import { ActionForm } from '@/components/workspace/action-form'
import { Field, SelectField } from '@/components/workspace/form-fields'
import { OrgField } from '@/components/workspace/org-field'
import { Badge, PageHeader, Panel } from '@/components/workspace/primitives'
import { can, mayManage, roles } from '@/lib/permissions'
import { listInvitations, listMembers } from '@/lib/team'
import { requireWorkspace } from '@/lib/workspace'
import { SameBusiness } from '@/components/workspace/same-business'

export default async function TeamPage() {
  await connection()
  const me = await requireWorkspace()
  const manage = can(me.role, 'team.manage')
  const members = await listMembers(me.id)
  const waiting = manage ? await listInvitations(me.id) : []

  return (
    <>
      <SameBusiness id={me.id} />
      <PageHeader title="Team" description="Who works in this business, and what they may do." />
      <Panel title="Members">
        <ul className="divide-y divide-border">
          {members.map((m) => (
            <li key={m.userId} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3 text-sm">
              <span>
                <span className="font-medium">{m.name}</span>
                <span className="ml-2 text-muted-foreground">{m.email}</span>
              </span>
              <span className="flex flex-wrap items-center gap-3">
                {can(me.role, 'roles.change') ? (
                  <ActionForm action={changeRole} className="flex items-center gap-2">
                    <OrgField id={me.id} />
                    <input type="hidden" name="userId" value={m.userId} />
                    <select name="role" defaultValue={m.role} aria-label={`Role of ${m.email}`} className="h-8 rounded-lg border border-input bg-card px-2">
                      {roles.map((r) => (
                        <option key={r} value={r}>
                          {r}
                        </option>
                      ))}
                    </select>
                    <Button type="submit" variant="outline" size="sm">
                      Change
                    </Button>
                  </ActionForm>
                ) : (
                  <Badge>{m.role}</Badge>
                )}
                {manage && m.userId !== me.userId && mayManage(me.role, m.role) && (
                  <ActionForm action={removeFromTeam} className="flex items-center gap-2">
                    <OrgField id={me.id} />
                    <input type="hidden" name="userId" value={m.userId} />
                    <Button type="submit" variant="ghost" size="sm">
                      Remove
                    </Button>
                  </ActionForm>
                )}
              </span>
            </li>
          ))}
        </ul>
      </Panel>
      {manage && (
        <Panel title="Invite someone">
          <ActionForm action={inviteMember} className="flex flex-wrap items-end gap-3 p-5">
            <OrgField id={me.id} />
            <Field label="Email" name="email" type="email" required maxLength={200} className="min-w-64 flex-1" />
            <SelectField label="Role" name="role" options={roles.filter((r) => mayManage(me.role, r))} defaultValue="member" />
            <Button type="submit" size="lg">
              Send invitation
            </Button>
          </ActionForm>
          {waiting.length > 0 && (
            <ul className="divide-y divide-border border-t border-border">
              {waiting.map((i) => (
                <li key={i.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3 text-sm">
                  <span>
                    {i.email} <span className="text-muted-foreground">invited as {i.role}</span>
                  </span>
                  {mayManage(me.role, i.role) && (
                    <ActionForm action={cancelInvitation} className="flex items-center gap-2">
                      <OrgField id={me.id} />
                      <input type="hidden" name="invitationId" value={i.id} />
                      <Button type="submit" variant="ghost" size="sm">
                        Cancel<span className="sr-only"> invitation for {i.email}</span>
                      </Button>
                    </ActionForm>
                  )}
                </li>
              ))}
            </ul>
          )}
        </Panel>
      )}
    </>
  )
}

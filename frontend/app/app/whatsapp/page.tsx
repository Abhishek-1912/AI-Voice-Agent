import { connection } from 'next/server'
import { deleteTemplate, saveTemplate } from '@/app/actions/whatsapp'
import { TextArea } from '@/components/agents/text-area'
import { Button } from '@/components/ui/button'
import { ActionForm } from '@/components/workspace/action-form'
import { Field } from '@/components/workspace/form-fields'
import { OrgField } from '@/components/workspace/org-field'
import { PageHeader, Panel } from '@/components/workspace/primitives'
import { SameBusiness } from '@/components/workspace/same-business'
import { TestMode } from '@/components/workspace/test-mode'
import { pool } from '@/lib/db'
import { can } from '@/lib/permissions'
import { listTemplates, PLACEHOLDERS } from '@/lib/whatsapp'
import { requireWorkspace } from '@/lib/workspace'

export default async function WhatsAppPage() {
  await connection()
  const workspace = await requireWorkspace()
  const templates = await listTemplates(pool, workspace.id)
  const manage = can(workspace.role, 'whatsapp.manage')

  return (
    <>
      <SameBusiness id={workspace.id} />
      <PageHeader title="WhatsApp" description="Write message templates, then send them from a lead's page." />
      <TestMode what="WhatsApp is not connected yet, so no message is sent. Each one is only written out and kept on the lead's page." />
      <Panel title="Your templates">
        {templates.length === 0 && <p className="p-5 text-sm text-muted-foreground">No templates yet.</p>}
        <ul className="divide-y divide-border">
          {templates.map((tpl) => (
            <li key={tpl.id} className="flex flex-col gap-2 p-5 md:flex-row md:items-start md:justify-between">
              <div className="min-w-0">
                <p className="font-semibold">{tpl.name}</p>
                <p className="whitespace-pre-wrap break-words text-sm text-muted-foreground">{tpl.body}</p>
              </div>
              {manage && (
                <ActionForm action={deleteTemplate}>
                  <OrgField id={workspace.id} />
                  <input type="hidden" name="templateId" value={tpl.id} />
                  <Button type="submit" variant="outline" size="sm">
                    Remove<span className="sr-only"> {tpl.name}</span>
                  </Button>
                </ActionForm>
              )}
            </li>
          ))}
        </ul>
      </Panel>
      <Panel title="New template">
        {!manage ? (
          <p className="p-5 text-sm text-muted-foreground">Only an owner or admin can make templates.</p>
        ) : (
          <ActionForm action={saveTemplate} clearWhenSaved className="flex flex-col items-start gap-3 p-5">
            <OrgField id={workspace.id} />
            <Field label="Template name" name="name" required maxLength={60} autoComplete="off" className="w-full max-w-sm" />
            <TextArea label="Message" name="body" rows={4} maxLength={1000} required />
            <p className="text-sm text-muted-foreground">
              Fill-ins: {PLACEHOLDERS.map((p) => `{{${p}}}`).join(', ')}. A person gets at most three messages a day, and only if they gave consent and are not on the Do Not Call list.
            </p>
            <Button type="submit" size="lg">
              Save template
            </Button>
          </ActionForm>
        )}
      </Panel>
    </>
  )
}

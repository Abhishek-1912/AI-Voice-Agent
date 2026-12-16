import { connection } from 'next/server'
import { saveSettings } from '@/app/actions/admin'
import { Button } from '@/components/ui/button'
import { ActionForm } from '@/components/workspace/action-form'
import { Field } from '@/components/workspace/form-fields'
import { PageHeader, Panel } from '@/components/workspace/primitives'
import { settingFields } from '@/lib/setting-fields'
import { storedSettings } from '@/lib/platform-settings'
import { requireProductOwner } from '@/lib/product-owner'

export default async function SettingsPage() {
  await connection()
  await requireProductOwner()
  const stored = await storedSettings()
  return (
    <>
      <PageHeader title="Settings" description="Prices and limits for every business. An empty box uses the server’s own setting." />
      <Panel>
        <ActionForm action={saveSettings} className="flex flex-col gap-4 p-5">
          {settingFields.map((f) => {
            const value = stored[f.key]
            const shown = value === undefined ? '' : String(f.money ? value / 100 : value)
            return <Field key={`${f.name}-${shown}`} label={f.label} name={f.name} inputMode="decimal" defaultValue={shown} className="max-w-sm" />
          })}
          <Field label="Why" name="reason" required maxLength={200} className="max-w-sm" />
          <Button type="submit" size="lg" className="self-start">
            Save settings
          </Button>
        </ActionForm>
      </Panel>
    </>
  )
}

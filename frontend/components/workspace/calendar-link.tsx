import { headers } from 'next/headers'
import { changeCalendarLink } from '@/app/actions/workspace'
import { Button } from '@/components/ui/button'
import { ActionForm } from '@/components/workspace/action-form'
import { OrgField } from '@/components/workspace/org-field'
import { Panel } from '@/components/workspace/primitives'

/** For owners and admins only: whoever has the link can read the appointments. */
export async function CalendarLink({ id, calendarKey }: { id: number; calendarKey: string | null }) {
  const host = (await headers()).get('host') ?? 'localhost:3000'
  const local = /^(localhost|127\.)/.test(host)
  const address = `${host}/api/calendar/${calendarKey}`
  const button = (turn: 'on' | 'off', label: string) => (
    <ActionForm action={changeCalendarLink} className="flex flex-wrap items-center gap-2">
      <OrgField id={id} />
      <input type="hidden" name="turn" value={turn} />
      <Button type="submit" variant="outline" size="sm">
        {label}
      </Button>
    </ActionForm>
  )
  return (
    <Panel title="Show appointments in your calendar">
      <div className="flex flex-col items-start gap-3 p-5 text-sm">
        <p className="text-muted-foreground">
          Add one private link to your calendar app and appointments appear there by themselves. The calendar app decides
          how often it looks for changes, so a new one can take some hours.
        </p>
        {!calendarKey ? (
          button('on', 'Make a calendar link')
        ) : (
          <>
            <code className="w-full break-all rounded-lg bg-muted px-3 py-2 font-mono text-xs select-all">
              {`${local ? 'http' : 'https'}://${address}`}
            </code>
            <a href={`webcal://${address}`} className="font-semibold text-primary hover:underline">
              Open in the calendar app on this device
            </a>
            <p className="text-xs text-muted-foreground">
              Keep it private: anyone with it can read names and phone numbers.
              {local && ' It works only on this computer until the product is online, so Google Calendar cannot read it yet.'}
            </p>
            <div className="flex flex-wrap gap-3">
              {button('on', 'New link, stop the old one')}
              {button('off', 'Turn off')}
            </div>
          </>
        )}
      </div>
    </Panel>
  )
}

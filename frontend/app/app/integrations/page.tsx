import { requireWorkspace } from '@/lib/workspace'
import { SameBusiness } from '@/components/workspace/same-business'
import Link from 'next/link'
import { ArrowUpRight, CalendarDays, Mail, MessageSquare, Phone, Table2, Users, Webhook, Zap } from 'lucide-react'
import { Badge, PageHeader } from '@/components/workspace/primitives'
import { SoonCard } from '@/components/workspace/soon'
import { OutgoingHook } from '@/components/workspace/outgoing-hook'
import { can } from '@/lib/permissions'

const working = [
  { icon: MessageSquare, title: 'WhatsApp messages', body: 'Open WhatsApp with the message written. Your team presses send.', href: '/app/leads', action: 'Open leads' },
  { icon: Phone, title: 'Phone from your device', body: 'Call a lead yourself with one tap. The AI does not make phone calls yet.', href: '/app/leads', action: 'Open leads' },
  { icon: CalendarDays, title: 'Add to Google Calendar', body: 'Save an appointment to your calendar with one click.', href: '/app/appointments', action: 'Open appointments' },
  { icon: CalendarDays, title: 'Calendar link', body: 'Appointments appear in your calendar app by themselves.', href: '/app/appointments', action: 'Get your link' },
  { icon: Webhook, title: 'Website forms', body: 'Your website sends new enquiries straight into Leads.', href: '/app/leads', action: 'Get your link' },
  { icon: Zap, title: 'Pabbly and Zapier', body: 'Connect other tools to the same private link.', href: '/app/leads', action: 'Get your link' },
  { icon: MessageSquare, title: 'WhatsApp templates (test mode)', body: 'Write templates and prepare messages for each lead. Nothing is sent until WhatsApp Business is connected.', href: '/app/whatsapp', action: 'Open WhatsApp' },
  { icon: Users, title: 'CRM link (test mode)', body: 'Match your fields to Zoho CRM or HubSpot and see what would be sent. Nothing is sent until you sign in to your CRM.', href: '/app/crm', action: 'Open CRM' },
  { icon: Mail, title: 'Email', body: 'A team member gets an email when a caller asks for a person.', href: '/app/agents', action: 'Set up handoff' },
]

const planned = [
  { icon: Phone, title: 'AI phone calls', body: 'The AI employee answers and makes real phone calls.' },
  { icon: Table2, title: 'Google Sheets', body: 'A direct link, without Zapier or Make in between.' },
]

export default async function IntegrationsPage() {
  const { id, role } = await requireWorkspace()
  return (
    <>
      <SameBusiness id={id} />
      <PageHeader title="Integrations" description="Connect the tools your team already uses." />
      {can(role, 'business.edit') && <OutgoingHook id={id} />}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {working.map((w) => (
          <article key={w.title} className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-5 shadow-sm shadow-ink/5">
            <div className="flex items-center justify-between">
              <span className="flex size-10 items-center justify-center rounded-xl bg-accent text-primary">
                <w.icon className="size-5" aria-hidden="true" />
              </span>
              <Badge tone="primary">Available</Badge>
            </div>
            <h3 className="font-bold">{w.title}</h3>
            <p className="text-sm leading-relaxed text-muted-foreground">{w.body}</p>
            <Link href={w.href} className="mt-auto flex items-center gap-1 text-sm font-semibold text-primary hover:underline">
              {w.action} <ArrowUpRight className="size-4" aria-hidden="true" />
            </Link>
          </article>
        ))}
        {planned.map((p) => (
          <SoonCard key={p.title} {...p} />
        ))}
      </div>
    </>
  )
}

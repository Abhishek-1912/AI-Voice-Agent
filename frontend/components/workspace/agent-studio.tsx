'use client'

import { useState } from 'react'
import { FileText, FlaskConical, History, Lock, Play, Plus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Badge, Panel, statusTone } from '@/components/workspace/primitives'
import { agents } from '@/lib/demo-data'
import { cn } from '@/lib/utils'

const tabs = ['Instructions', 'Knowledge', 'Fields', 'Tools', 'Versions'] as const
type Tab = (typeof tabs)[number]

const inputClass =
  'w-full rounded-lg border border-input bg-card px-3 py-2 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/30'

const tools = [
  { name: 'inventory.lookup', scope: 'Read', confirm: false, enabled: true },
  { name: 'calendar.book', scope: 'Write', confirm: true, enabled: true },
  { name: 'crm.update_lead', scope: 'Write', confirm: false, enabled: true },
  { name: 'whatsapp.send_template', scope: 'Write', confirm: true, enabled: true },
  { name: 'call.transfer', scope: 'Action', confirm: false, enabled: true },
  { name: 'payment.link', scope: 'Write', confirm: true, enabled: false },
]

const fields = [
  { key: 'budget', type: 'currency_range', required: true },
  { key: 'location', type: 'string', required: true },
  { key: 'unit_type', type: 'enum(1BHK…4BHK, Villa)', required: true },
  { key: 'timeline', type: 'enum', required: false },
  { key: 'callback_at', type: 'datetime', required: false },
]

const knowledge = [
  { name: 'Skyline Heights — FAQ.pdf', status: 'Indexed', size: '412 KB' },
  { name: 'Inventory feed (live API)', status: 'Synced 4m ago', size: '86 units' },
  { name: 'Payment plans 2026.docx', status: 'Processing', size: '128 KB' },
]

const versions = [
  { v: 'v7', note: 'Added Marathi + Telugu; stricter loan-query transfer', by: 'Neha K.', at: '9 Dec', qa: 92, live: true },
  { v: 'v6', note: 'Shortened greeting; WhatsApp confirmation', by: 'Rahul M.', at: '2 Dec', qa: 89, live: false },
  { v: 'v5', note: 'Inventory lookup tool enabled', by: 'Neha K.', at: '26 Nov', qa: 84, live: false },
]

export function AgentStudio() {
  const [selected, setSelected] = useState(agents[0].id)
  const [tab, setTab] = useState<Tab>('Instructions')
  const [toolState, setToolState] = useState(tools)
  const agent = agents.find((a) => a.id === selected)!

  return (
    <div className="grid gap-6 lg:grid-cols-[18rem_1fr]">
      <div className="flex flex-col gap-3">
        <Button variant="outline" size="lg" className="h-10 justify-start">
          <Plus data-icon="inline-start" /> New from template
        </Button>
        <ul className="flex flex-col gap-2" aria-label="AI employees">
          {agents.map((a) => (
            <li key={a.id}>
              <button
                type="button"
                onClick={() => setSelected(a.id)}
                aria-pressed={a.id === selected}
                className={cn(
                  'flex w-full flex-col gap-2 rounded-xl border bg-card p-4 text-left transition-colors',
                  a.id === selected ? 'border-primary ring-3 ring-primary/15' : 'border-border hover:border-muted-foreground/40',
                )}
              >
                <span className="flex items-center justify-between gap-2">
                  <span className="truncate text-sm font-medium">{a.name}</span>
                  <Badge tone={statusTone(a.status)}>{a.status}</Badge>
                </span>
                <span className="font-mono text-xs text-muted-foreground">
                  {a.direction} · {a.version} · QA {a.qaScore}
                </span>
                <span className="text-xs text-muted-foreground">{a.languages.join(', ')}</span>
              </button>
            </li>
          ))}
        </ul>
      </div>

      <Panel>
        <div className="flex flex-col gap-4 border-b border-border p-5 md:flex-row md:items-center md:justify-between">
          <div>
            <h2 className="text-lg font-semibold">{agent.name}</h2>
            <p className="font-mono text-xs text-muted-foreground">
              Editing draft based on {agent.version} · published versions are immutable
            </p>
          </div>
          <div className="flex gap-2">
            <Button variant="outline" size="lg">
              <Play data-icon="inline-start" /> Test call
            </Button>
            <Button variant="outline" size="lg">
              <FlaskConical data-icon="inline-start" /> Run QA suite
            </Button>
            <Button size="lg">Publish v8</Button>
          </div>
        </div>

        <div role="tablist" aria-label="Agent configuration" className="flex gap-1 overflow-x-auto border-b border-border px-3">
          {tabs.map((t) => (
            <button
              key={t}
              role="tab"
              type="button"
              aria-selected={tab === t}
              onClick={() => setTab(t)}
              className={cn(
                '-mb-px shrink-0 border-b-2 px-3 py-3 text-sm transition-colors',
                tab === t ? 'border-primary font-medium text-foreground' : 'border-transparent text-muted-foreground hover:text-foreground',
              )}
            >
              {t}
            </button>
          ))}
        </div>

        <div role="tabpanel" className="p-5">
          {tab === 'Instructions' && (
            <div className="grid gap-5 md:grid-cols-2">
              <label className="flex flex-col gap-1.5 text-sm font-medium">
                Name
                <input className={inputClass} defaultValue={agent.name} />
              </label>
              <label className="flex flex-col gap-1.5 text-sm font-medium">
                Direction
                <select className={inputClass} defaultValue={agent.direction}>
                  <option>Inbound</option>
                  <option>Outbound</option>
                  <option>Both</option>
                </select>
              </label>
              <label className="flex flex-col gap-1.5 text-sm font-medium">
                Primary language
                <select className={inputClass} defaultValue={agent.languages[0]}>
                  {agent.languages.map((l) => (
                    <option key={l}>{l}</option>
                  ))}
                </select>
              </label>
              <label className="flex flex-col gap-1.5 text-sm font-medium">
                Voice
                <select className={inputClass} defaultValue="Ananya — warm, mid-pace">
                  <option>Ananya — warm, mid-pace</option>
                  <option>Kabir — calm, low</option>
                  <option>Isha — bright, fast</option>
                </select>
              </label>
              <label className="flex flex-col gap-1.5 text-sm font-medium md:col-span-2">
                <span className="flex items-center gap-2">
                  Opening disclosure <Lock className="size-3.5 text-muted-foreground" aria-label="Required" />
                </span>
                <input
                  className={inputClass}
                  defaultValue="Namaste, main Priya hoon — Skyline Heights ki AI assistant. Yeh call quality ke liye record ho sakti hai."
                />
                <span className="text-xs font-normal text-muted-foreground">
                  Must state AI identity and recording. Approved by workspace owner.
                </span>
              </label>
              <label className="flex flex-col gap-1.5 text-sm font-medium md:col-span-2">
                Business instructions
                <textarea
                  rows={6}
                  className={cn(inputClass, 'leading-relaxed')}
                  defaultValue={`You qualify home-buyer leads for Skyline Heights, Sector 62, Noida.\n- Ask budget, preferred unit type, location and timeline.\n- Use inventory.lookup before mentioning availability.\n- Offer a site visit and book with calendar.book.\n- Transfer loan, legal or pricing-negotiation questions to a human.`}
                />
              </label>
            </div>
          )}

          {tab === 'Knowledge' && (
            <div className="flex flex-col gap-4">
              <ul className="divide-y divide-border rounded-lg border border-border">
                {knowledge.map((k) => (
                  <li key={k.name} className="flex items-center gap-3 px-4 py-3 text-sm">
                    <FileText className="size-4 text-muted-foreground" aria-hidden="true" />
                    <span className="flex-1 truncate">{k.name}</span>
                    <span className="hidden font-mono text-xs text-muted-foreground sm:inline">{k.size}</span>
                    <Badge tone={k.status === 'Processing' ? 'signal' : 'primary'}>{k.status}</Badge>
                  </li>
                ))}
              </ul>
              <div className="flex flex-col items-center gap-2 rounded-lg border border-dashed border-border px-4 py-8 text-center">
                <p className="text-sm font-medium">Drop PDF, DOCX, TXT or CSV</p>
                <p className="text-xs text-muted-foreground">Uploaded content can&apos;t override system policies or tool scopes.</p>
              </div>
            </div>
          )}

          {tab === 'Fields' && (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="text-left text-xs text-muted-foreground">
                  <tr>
                    <th className="pb-2 font-medium">Field</th>
                    <th className="pb-2 font-medium">Type</th>
                    <th className="pb-2 font-medium">Required</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {fields.map((f) => (
                    <tr key={f.key}>
                      <td className="py-2.5 font-mono text-xs">{f.key}</td>
                      <td className="py-2.5 font-mono text-xs text-muted-foreground">{f.type}</td>
                      <td className="py-2.5">{f.required ? <Badge tone="primary">Required</Badge> : <Badge>Optional</Badge>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {tab === 'Tools' && (
            <ul className="divide-y divide-border rounded-lg border border-border">
              {toolState.map((t, i) => (
                <li key={t.name} className="flex flex-wrap items-center gap-3 px-4 py-3 text-sm">
                  <span className="flex-1 font-mono text-xs">{t.name}</span>
                  <Badge>{t.scope}</Badge>
                  {t.confirm && <Badge tone="signal">Needs confirmation</Badge>}
                  <label className="flex items-center gap-2 text-xs text-muted-foreground">
                    <input
                      type="checkbox"
                      checked={t.enabled}
                      onChange={() =>
                        setToolState((s) => s.map((x, j) => (j === i ? { ...x, enabled: !x.enabled } : x)))
                      }
                      className="size-4 accent-primary"
                    />
                    Allowed
                  </label>
                </li>
              ))}
            </ul>
          )}

          {tab === 'Versions' && (
            <ol className="flex flex-col gap-3">
              {versions.map((v) => (
                <li key={v.v} className="flex flex-wrap items-center gap-4 rounded-lg border border-border px-4 py-3">
                  <History className="size-4 text-muted-foreground" aria-hidden="true" />
                  <span className="font-mono text-sm font-semibold">{v.v}</span>
                  <span className="min-w-0 flex-1 text-sm">{v.note}</span>
                  <span className="font-mono text-xs text-muted-foreground">
                    {v.by} · {v.at} · QA {v.qa}
                  </span>
                  {v.live ? <Badge tone="primary">Live</Badge> : <Button variant="ghost" size="sm">Roll back</Button>}
                </li>
              ))}
            </ol>
          )}
        </div>
      </Panel>
    </div>
  )
}

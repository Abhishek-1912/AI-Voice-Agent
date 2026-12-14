// What each tab of an AI employee shows. One function per tab.
import { restoreVersionAction, saveDraftAction } from '@/app/actions/agents'
import { ConfirmButton } from '@/components/agents/confirm-button'
import { StudioForm } from '@/components/agents/studio-form'
import { TextArea } from '@/components/agents/text-area'
import { ActionForm } from '@/components/workspace/action-form'
import { Field } from '@/components/workspace/form-fields'
import { OrgField } from '@/components/workspace/org-field'
import { Badge, Panel } from '@/components/workspace/primitives'
import { agentLanguages, changedSections, sections } from '@/lib/agents/config'
import type { Agent, Version, Voice } from '@/lib/agents/queries'
import { formatIST } from '@/lib/db/queries'

type Tab = { org: number; agent: Agent; edit: boolean }

const control =
  'h-10 w-full rounded-lg border border-input bg-card px-3 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/30'

function Choice({ label, name, value, choices }: { label: string; name: string; value: string; choices: [string, string][] }) {
  return (
    <label className="flex flex-col gap-1.5 text-sm">
      <span className="text-muted-foreground">{label}</span>
      <select name={name} defaultValue={value} className={control}>
        {choices.map(([id, shown]) => (
          <option key={id} value={id}>
            {shown}
          </option>
        ))}
      </select>
    </label>
  )
}

export function Basics({ org, agent, edit }: Tab) {
  const { draft } = agent
  return (
    <Panel title="Basics">
      <StudioForm action={saveDraftAction} org={org} id={agent.id} section="basics" revision={agent.draftRevision} edit={edit}>
        <Field label="Name" name="name" required maxLength={120} defaultValue={draft.name} />
        <Field label="Role" name="role" maxLength={120} placeholder="Receptionist" defaultValue={draft.role} />
        <TextArea label="Description" name="description" rows={3} maxLength={500} defaultValue={agent.description} hint="A note for your team. It is never said to a caller." />
      </StudioForm>
    </Panel>
  )
}

export function VoiceTab({ org, agent, edit, voices }: Tab & { voices: { provider: string; voices: Voice[] } | null }) {
  const { draft } = agent
  const offered = voices?.voices ?? []
  // A saved voice stays chosen even when the list cannot be read.
  const listed = !draft.voice.voice || offered.some((v) => v.id === draft.voice.voice) ? offered : [{ id: draft.voice.voice, name: draft.voice.voice }, ...offered]
  return (
    <Panel title="Voice and personality">
      <StudioForm action={saveDraftAction} org={org} id={agent.id} section="voice" revision={agent.draftRevision} edit={edit}>
        <input type="hidden" name="provider" value={voices?.provider ?? draft.voice.provider} />
        <Choice label="Language" name="language" value={draft.language} choices={agentLanguages.map((l) => [l, l])} />
        <Choice label="Voice" name="voice" value={draft.voice.voice} choices={[['', 'Usual voice'], ...listed.map((v): [string, string] => [v.id, v.name])]} />
        <Field label="Speed (0.8 slow to 1.2 fast)" name="pace" type="number" min={0.8} max={1.2} step={0.05} required defaultValue={draft.voice.pace} />
        <Choice label="Tone" name="tone" value={draft.personality.tone} choices={[['', 'Not set'], ['warm', 'Warm'], ['professional', 'Professional'], ['brief', 'Brief']]} />
        <Choice label="Manner" name="formality" value={draft.personality.formality} choices={[['', 'Not set'], ['formal', 'Formal'], ['casual', 'Casual']]} />
        {!voices && <p className="text-xs text-muted-foreground md:col-span-2">The list of voices cannot be read now. Check that the voice service is running.</p>}
        <TextArea label="How it should behave" name="notes" rows={3} maxLength={1000} defaultValue={draft.personality.notes} />
        <TextArea label="First sentence" name="greeting" rows={2} maxLength={400} required defaultValue={draft.greeting} hint="Every call first says it is an AI assistant and that the call is recorded. Do not repeat that here." />
      </StudioForm>
    </Panel>
  )
}

export function Instructions({ org, agent, edit }: Tab) {
  const { draft } = agent
  return (
    <Panel title="Instructions and rules">
      <StudioForm action={saveDraftAction} org={org} id={agent.id} section="instructions" revision={agent.draftRevision} edit={edit}>
        <TextArea label="What should it do?" name="instructions" rows={7} maxLength={4000} required defaultValue={draft.instructions} />
        <TextArea label="Always" name="always" maxLength={4100} defaultValue={draft.rules.always.join('\n')} hint="One rule on each line, up to 20." />
        <TextArea label="Never" name="never" maxLength={4100} defaultValue={draft.rules.never.join('\n')} hint="One rule on each line, up to 20." />
        <Field label="Details to collect, separated by commas" name="collect" maxLength={2000} defaultValue={draft.fields.map((f) => f.label).join(', ')} className="md:col-span-2" />
        <Field label="Longest call, in minutes (1 to 10)" name="minutes" type="number" min={1} max={10} step="any" required defaultValue={draft.maxCallSeconds / 60} />
      </StudioForm>
    </Panel>
  )
}

export function Versions({ org, agent, edit, versions }: Tab & { versions: Version[] }) {
  if (!versions.length)
    return (
      <Panel title="Versions">
        <p className="p-5 text-sm text-muted-foreground">Nothing published yet.</p>
      </Panel>
    )
  return (
    <Panel title="Versions">
      <ul className="divide-y divide-border">
        {versions.map((v) => {
          const differs = changedSections(v.config, agent.draft)
          return (
            <li key={v.id} className="flex flex-col gap-2 p-5 text-sm">
              <div className="flex flex-wrap items-center gap-2">
                <strong className="font-medium">{`Version ${v.number}`}</strong>
                {v.id === agent.publishedVersionId && <Badge tone="primary">Live</Badge>}
                <span className="text-muted-foreground">{[formatIST(v.createdAt), v.by].filter(Boolean).join(' · ')}</span>
              </div>
              {v.note && <p>{v.note}</p>}
              <p className="text-xs text-muted-foreground">{differs.length ? `Differs from the draft in: ${differs.join(', ')}` : 'Same as the draft.'}</p>
              <details>
                <summary className="cursor-pointer text-primary">View settings</summary>
                <dl className="mt-3 grid gap-x-4 gap-y-2 sm:grid-cols-[12rem_1fr]">
                  {sections.map(([label, , shown]) => (
                    <div key={label} className="contents">
                      <dt className="text-muted-foreground">{label}</dt>
                      <dd className="whitespace-pre-wrap break-words">{shown(v.config) || '—'}</dd>
                    </div>
                  ))}
                </dl>
              </details>
              {edit && differs.length > 0 && (
                <ActionForm action={restoreVersionAction} className="flex flex-wrap items-center gap-3">
                  <input type="hidden" name="id" value={agent.id} />
                  <input type="hidden" name="version" value={v.id} />
                  <input type="hidden" name="revision" value={agent.draftRevision} />
                  <OrgField id={org} />
                  <ConfirmButton ask={`Replace the draft with version ${v.number}? Changes you have not published are lost.`}>Restore to draft</ConfirmButton>
                </ActionForm>
              )}
            </li>
          )
        })}
      </ul>
    </Panel>
  )
}

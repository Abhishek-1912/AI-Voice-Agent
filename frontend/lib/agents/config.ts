// The settings of an AI caller: one document, edited as a draft and frozen in each published version.
// Pure, so tests can load it with plain Node. backend/agent/spec.py accepts the same document.

export const agentLanguages = ['Telugu', 'Hindi', 'English'] as const
export type AgentLanguage = (typeof agentLanguages)[number]

export type AgentConfig = {
  schema: 1
  name: string
  role: string
  language: AgentLanguage
  voice: { provider: string; voice: string; pace: number }
  greeting: string
  personality: { tone: '' | 'warm' | 'professional' | 'brief'; formality: '' | 'formal' | 'casual'; notes: string }
  instructions: string
  rules: { always: string[]; never: string[] }
  knowledge: { title: string; content: string }[]
  knowledgeIds: number[]
  fields: { key: string; label: string; ask: string; required: boolean }[]
  capabilities: { booking: boolean; qualification: boolean }
  handoff: { enabled: boolean; onRequest: boolean; topics: string[]; message: string; notifyUserId: string | null }
  maxCallSeconds: number
}

export const MAX_FIELDS = 12
export const MAX_LABEL = 500
export const MAX_KNOWLEDGE = 6000

export type ParsedConfig = { ok: true; config: AgentConfig } | { ok: false; errors: Record<string, string> }

class Invalid extends Error {}

type Value = Record<string, unknown>

function object(value: unknown): Value {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Invalid('is missing')
  return value as Value
}

function str(value: unknown, max: number, required = false) {
  if (typeof value !== 'string') throw new Invalid('must be text')
  const text = value.trim()
  if (required && !text) throw new Invalid('is required')
  if (text.length > max) throw new Invalid(`can be ${max} characters at most`)
  return text
}

function oneOf<T extends string>(value: unknown, allowed: readonly T[]) {
  if (!allowed.includes(value as T)) throw new Invalid('is not one of the choices')
  return value as T
}

function list<T>(value: unknown, max: number, item: (v: unknown) => T) {
  if (!Array.isArray(value)) throw new Invalid('must be a list')
  if (value.length > max) throw new Invalid(`can have ${max} entries at most`)
  return value.map(item)
}

function flag(value: unknown) {
  if (typeof value !== 'boolean') throw new Invalid('must be yes or no')
  return value
}

function number(value: unknown, min: number, max: number) {
  if (typeof value !== 'number' || !(value >= min && value <= max)) throw new Invalid(`must be between ${min} and ${max}`)
  return value
}

// Each part of the settings as the screen names it: the tab, then the field.
const PARTS: Record<string, string> = {
  name: 'Basics: “Name”',
  role: 'Basics: “Role”',
  language: 'Voice and personality: “Language”',
  voice: 'Voice and personality: “Voice” or “Speed”',
  greeting: 'Voice and personality: “First sentence”',
  personality: 'Voice and personality: “How it should behave”',
  instructions: 'Instructions and rules: “What should it do?”',
  rules: 'Instructions and rules: “Always” or “Never”',
  knowledge: 'Knowledge: the ticked items',
  knowledgeIds: 'Knowledge: the ticked items',
  fields: 'Booking and questions: the lead questions',
  capabilities: 'Booking and questions',
  handoff: 'Handoff',
  maxCallSeconds: 'Instructions and rules: “Longest call”',
}

/** Checks settings from anywhere and returns a clean copy, or what is wrong with each part. */
export function parseConfig(value: unknown): ParsedConfig {
  const errors: Record<string, string> = {}
  if (!value || typeof value !== 'object' || (value as Value).schema !== 1) return { ok: false, errors: { schema: 'These are not AI caller settings' } }
  const input = value as Value
  const part = <T>(name: string, read: (v: unknown) => T): T => {
    try {
      return read(input[name])
    } catch (error) {
      if (!(error instanceof Invalid)) throw error
      errors[name] = `${PARTS[name]} ${error.message}`
      return undefined as T
    }
  }
  const lines = (value: unknown) => list(value, 20, (v) => str(v, 200, true))

  const config: AgentConfig = {
    schema: 1,
    name: part('name', (v) => str(v, 120, true)),
    role: part('role', (v) => str(v, 120)),
    language: part('language', (v) => oneOf(v, agentLanguages)),
    voice: part('voice', (v) => {
      const voice = object(v)
      return { provider: str(voice.provider, 40), voice: str(voice.voice, 40), pace: number(voice.pace, 0.8, 1.2) }
    }),
    greeting: part('greeting', (v) => str(v, 400, true)),
    personality: part('personality', (v) => {
      const p = object(v)
      return {
        tone: oneOf(p.tone, ['', 'warm', 'professional', 'brief'] as const),
        formality: oneOf(p.formality, ['', 'formal', 'casual'] as const),
        notes: str(p.notes, 1000),
      }
    }),
    instructions: part('instructions', (v) => str(v, 4000, true)),
    rules: part('rules', (v) => {
      const rules = object(v)
      return { always: lines(rules.always), never: lines(rules.never) }
    }),
    knowledge: part('knowledge', (v) => {
      const items = list(v ?? [], 100, (item) => {
        const k = object(item)
        return { title: str(k.title, 160, true), content: str(k.content, 4000, true) }
      })
      if (items.reduce((sum, k) => sum + k.title.length + k.content.length, 0) > MAX_KNOWLEDGE)
        throw new Invalid(`can be ${MAX_KNOWLEDGE} characters in total`)
      return items
    }),
    knowledgeIds: part('knowledgeIds', (v) =>
      list(v ?? [], 100, (id) => {
        if (!Number.isInteger(id) || (id as number) <= 0) throw new Invalid('has an invalid entry')
        return id as number
      }),
    ),
    fields: part('fields', (v) => {
      const fields = list(v, MAX_FIELDS, (item) => {
        const f = object(item)
        return { key: str(f.key, 20, true), label: str(f.label, MAX_LABEL, true), ask: str(f.ask, 500), required: flag(f.required) }
      })
      if (new Set(fields.map((f) => f.key)).size !== fields.length) throw new Invalid('has the same key twice')
      return fields
    }),
    capabilities: part('capabilities', (v) => {
      const c = object(v)
      return { booking: flag(c.booking), qualification: flag(c.qualification) }
    }),
    handoff: part('handoff', (v) => {
      const h = object(v)
      return {
        enabled: flag(h.enabled),
        onRequest: flag(h.onRequest),
        topics: lines(h.topics),
        message: str(h.message, 400),
        notifyUserId: h.notifyUserId === null ? null : str(h.notifyUserId, 100, true),
      }
    }),
    maxCallSeconds: part('maxCallSeconds', (v) => {
      const seconds = number(v, 60, 600)
      if (!Number.isInteger(seconds)) throw new Invalid('must be a whole number')
      return seconds
    }),
  }
  if (config.capabilities?.qualification && config.fields && !config.fields.some((f) => f.required))
    errors.capabilities = 'Booking and questions: mark at least one question as required, or switch off qualified leads'
  if (config.handoff?.enabled && !config.handoff.onRequest && !config.handoff.topics.length)
    errors.handoff = 'Handoff: choose when to hand a call to a person, or switch handoff off'
  return Object.keys(errors).length ? { ok: false, errors } : { ok: true, config }
}

/**
 * A list of details typed on one line, as fields. A detail that was there before keeps how it is asked.
 * Past the limit, the rest are kept together in the last field rather than dropped.
 */
export function detailsToFields(text: string, existing: AgentConfig['fields']): AgentConfig['fields'] {
  const labels = text.split(',').map((d) => d.trim()).filter(Boolean)
  if (labels.length > MAX_FIELDS) labels.splice(MAX_FIELDS - 1, Infinity, labels.slice(MAX_FIELDS - 1).join(','))
  const before = new Map(existing.map((f) => [f.label, f]))
  const used = new Set(existing.map((f) => f.key))
  let n = 0
  return labels.map((label) => {
    const kept = before.get(label)
    if (kept) {
      before.delete(label)
      return kept
    }
    while (used.has(`f${++n}`));
    return { key: `f${n}`, label, ask: '', required: false }
  })
}

type Section = [label: string, value: (c: AgentConfig) => unknown, shown: (c: AgentConfig) => string]
const same = (label: string, value: (c: AgentConfig) => string): Section => [label, value, value]

/** The settings as the screens name and show them. */
export const sections: Section[] = [
  same('Name', (c) => c.name),
  same('Role', (c) => c.role),
  same('Language', (c) => c.language),
  ['Voice', (c) => [c.voice.voice, c.voice.pace], (c) => `${c.voice.voice || 'Usual voice'}, speed ${c.voice.pace}`],
  same('First sentence', (c) => c.greeting),
  ['Tone and manner', (c) => c.personality, (c) => [c.personality.tone, c.personality.formality, c.personality.notes].filter(Boolean).join(' · ')],
  same('Instructions', (c) => c.instructions),
  ['Always', (c) => c.rules.always, (c) => c.rules.always.join('\n')],
  ['Never', (c) => c.rules.never, (c) => c.rules.never.join('\n')],
  ['Details to collect', (c) => c.fields, (c) => c.fields.map((f) => f.label).join(', ')],
  ['Longest call', (c) => c.maxCallSeconds, (c) => `${c.maxCallSeconds / 60} minutes`],
  same('Knowledge', (c) => c.knowledge.map((k) => `${k.title}: ${k.content}`).join('\n')),
  ['Booking and lead questions', (c) => c.capabilities, (c) => (c.capabilities.booking ? 'Books appointments' : 'No booking')],
  [
    'Handoff',
    (c) => c.handoff,
    ({ handoff: h }) =>
      h.enabled ? ['On', h.onRequest && 'when asked for a person', h.topics.length && `topics: ${h.topics.join(', ')}`, h.message].filter(Boolean).join(' · ') : 'Off',
  ],
]

// Text saved by the earlier form ends lines with "\r\n". That alone is not a change.
const comparable = (value: unknown) => JSON.stringify(value).replaceAll('\\r\\n', '\\n')

/** The parts that differ, by the names the screens use. Every screen decides "unpublished changes" with this. */
export function changedSections(before: AgentConfig, after: AgentConfig) {
  return sections.filter(([, value]) => comparable(value(before)) !== comparable(value(after))).map(([label]) => label)
}

/** The old form's columns as settings that make a call behave exactly as it did. */
export function configFromCaller(caller: { name: string; language: string; greeting: string; instructions: string; collect: string }): AgentConfig {
  return {
    schema: 1,
    name: caller.name,
    role: '',
    language: caller.language as AgentLanguage,
    voice: { provider: '', voice: '', pace: 1 },
    greeting: caller.greeting,
    personality: { tone: '', formality: '', notes: '' },
    instructions: caller.instructions,
    rules: { always: [], never: [] },
    knowledge: [],
    knowledgeIds: [],
    fields: detailsToFields(caller.collect, []),
    capabilities: { booking: true, qualification: false },
    handoff: { enabled: false, onRequest: false, topics: [], message: '', notifyUserId: null },
    maxCallSeconds: 600,
  }
}

/** The details to pick out of a call, as one line. A comma inside a question must not make it two. */
export function collectOf(config: AgentConfig) {
  const labels = config.fields.map((f) => f.label)
  return labels.join(labels.some((l) => l.includes(',')) ? '; ' : ', ')
}

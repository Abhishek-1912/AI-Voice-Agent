// The settings of an AI caller: what is accepted, and what the old form's columns turn into.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { changedSections, configFromCaller, detailsToFields, parseConfig } from '../../lib/agents/config.ts'

const sample = () => JSON.parse(readFileSync(new URL('../fixtures/agent-config.json', import.meta.url), 'utf8'))
const errorsOf = (change) => {
  const value = sample()
  change(value)
  const result = parseConfig(value)
  assert.equal(result.ok, false)
  return result.errors
}

test('the sample settings are accepted unchanged', () => {
  const result = parseConfig(sample())
  assert.equal(result.ok, true)
  assert.deepEqual(result.config, { ...sample(), knowledgeIds: [] })
})

test('what is outside the limits is refused, naming the field', () => {
  assert.ok(errorsOf((c) => (c.language = 'Klingon')).language)
  assert.ok(errorsOf((c) => (c.instructions = 'x'.repeat(4001))).instructions)
  assert.ok(errorsOf((c) => (c.name = '  ')).name)
  assert.ok(errorsOf((c) => (c.greeting = 'x'.repeat(401))).greeting)
  assert.ok(errorsOf((c) => (c.voice.pace = 2)).voice)
  assert.ok(errorsOf((c) => (c.fields = Array.from({ length: 13 }, (_, i) => ({ key: `f${i}`, label: 'x', ask: '', required: false })))).fields)
  assert.ok(errorsOf((c) => (c.fields = [c.fields[0], c.fields[0]])).fields)
  assert.ok(errorsOf((c) => (c.rules.never = Array(21).fill('no'))).rules)
  assert.ok(errorsOf((c) => (c.knowledge = [{ title: 'a', content: 'x'.repeat(4000) }, { title: 'b', content: 'x'.repeat(4000) }])).knowledge)
  assert.ok(errorsOf((c) => (c.maxCallSeconds = 601)).maxCallSeconds)
  assert.ok(errorsOf((c) => delete c.capabilities).capabilities)
})

test('anything that is not settings is refused without crashing', () => {
  for (const value of [null, 'x', 5, [], {}, { schema: 2 }]) assert.equal(parseConfig(value).ok, false, JSON.stringify(value))
})

test('the old columns become settings that change nothing about a call', () => {
  const config = configFromCaller({ name: 'Front desk', language: 'English', greeting: 'Hello.', instructions: 'Be polite', collect: 'Name, reason for calling' })
  assert.equal(parseConfig(config).ok, true)
  assert.deepEqual(config.fields.map((f) => f.label), ['Name', 'reason for calling'])
  assert.deepEqual([config.personality, config.rules, config.knowledge], [{ tone: '', formality: '', notes: '' }, { always: [], never: [] }, []])
  assert.deepEqual([config.capabilities, config.maxCallSeconds, config.voice], [{ booking: true, qualification: false }, 600, { provider: '', voice: '', pace: 1 }])
})

test('a long list of details keeps every one of them', () => {
  const collect = Array.from({ length: 15 }, (_, i) => `d${i}`).join(',')
  const config = configFromCaller({ name: 'a', language: 'Hindi', greeting: 'g', instructions: 'i', collect })
  assert.equal(parseConfig(config).ok, true)
  assert.equal(config.fields.length, 12)
  assert.equal(config.fields.map((f) => f.label).join(','), collect)
})

test('the longest list of details the old form allowed still makes valid settings', () => {
  const collect = 'a,'.repeat(250)
  const config = configFromCaller({ name: 'a', language: 'Hindi', greeting: 'g', instructions: 'i', collect })
  assert.equal(parseConfig(config).ok, true)
})

test('it says which parts differ, in the words of the screens', () => {
  const before = sample()
  assert.deepEqual(changedSections(before, structuredClone(before)), [])
  const after = { ...structuredClone(before), greeting: 'Changed.', instructions: 'Changed.', name: 'New name' }
  assert.deepEqual(changedSections(before, after), ['Name', 'First sentence', 'Instructions'])
})

test('editing the list of details keeps how each one is asked', () => {
  const old = [{ key: 'f1', label: 'Name', ask: 'May I have your name?', required: true }]
  assert.deepEqual(detailsToFields('City, Name', old), [
    { key: 'f2', label: 'City', ask: '', required: false },
    { key: 'f1', label: 'Name', ask: 'May I have your name?', required: true },
  ])
})

test('a different kind of line ending is not a change', () => {
  const before = { ...sample(), instructions: 'One.\r\nTwo.' }
  assert.deepEqual(changedSections(before, { ...before, instructions: 'One.\nTwo.' }), [])
})

test('qualification and handoff need to say when', () => {
  assert.ok(errorsOf((c) => ((c.capabilities.qualification = true), c.fields.forEach((f) => (f.required = false)))).capabilities)
  assert.ok(errorsOf((c) => (c.handoff = { enabled: true, onRequest: false, topics: [], message: '', notifyUserId: null })).handoff)
})

test('the text of the knowledge decides whether it changed', () => {
  const before = { ...sample(), knowledge: [{ title: 'a', content: 'b' }] }
  assert.deepEqual(changedSections(before, { ...before, knowledgeIds: [7] }), [])
  assert.deepEqual(changedSections(before, { ...before, knowledge: [{ title: 'a', content: 'c' }] }), ['Knowledge'])
})

test('what is wrong is said with the tab and the field as the screen names them', () => {
  const config = configFromCaller({ name: 'Desk', language: 'English', greeting: 'Hi', instructions: 'Be polite', collect: '' })
  const wrong = parseConfig({ ...config, instructions: '', greeting: '', maxCallSeconds: 5 })
  assert.equal(wrong.ok, false)
  assert.equal(wrong.errors.instructions, 'Instructions and rules: “What should it do?” is required')
  assert.equal(wrong.errors.greeting, 'Voice and personality: “First sentence” is required')
  assert.match(wrong.errors.maxCallSeconds, /^Instructions and rules: “Longest call” /)
  const handoff = parseConfig({ ...config, handoff: { ...config.handoff, enabled: true, onRequest: false, topics: [] } })
  assert.match(handoff.errors.handoff, /^Handoff: /)
})

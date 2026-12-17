import assert from 'node:assert/strict'
import { test } from 'node:test'
import { callerLanguages, templates } from '../../lib/templates.ts'

const keys = Object.keys(templates)

test('there is a starting point for each kind of business the product is sold to', () => {
  for (const key of ['general', 'clinic', 'school', 'realestate', 'jewellery', 'vehicles', 'salon', 'restaurant', 'fitness'])
    assert.ok(keys.includes(key), key)
})

test('every template has a first sentence in every language, within the limits of the form', () => {
  for (const [key, t] of Object.entries(templates)) {
    for (const language of callerLanguages) {
      const sentence = t.greeting[language]
      assert.ok(sentence && sentence.length <= 400, `${key} ${language}`)
    }
    assert.ok(t.name.length > 0 && t.name.length <= 120, `${key} name`)
    assert.ok(t.role.length > 0 && t.role.length <= 120, `${key} role`)
    assert.ok(t.label.length > 0 && t.collect.length > 0 && t.instructions.length > 0, key)
  }
})

test('the labels and names are all different, so people can tell the choices apart', () => {
  const all = Object.values(templates)
  assert.equal(new Set(all.map((t) => t.label)).size, all.length)
  assert.equal(new Set(all.map((t) => t.name)).size, all.length)
})

test('every template that deals with money, health or availability says what the AI must never promise', () => {
  for (const [key, t] of Object.entries(templates)) if (key !== 'general') assert.match(t.instructions, /\b(Never|Do not|not)\b/, key)
})

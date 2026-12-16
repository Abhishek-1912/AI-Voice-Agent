// Every action that changes a business's data must check which business the page was made for.
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { test } from 'node:test'

// These choose or join a business, so they cannot be tied to the one on the page.
const exempt = ['switchOrganization', 'joinTeam', 'keepBusiness', 'removeAccount']

// admin.ts is the product owner's and demo.ts is the public form: neither belongs to a business on the page.
const files = readdirSync(new URL('../../app/actions/', import.meta.url)).map((f) => f.replace('.ts', '')).filter((f) => !['admin', 'demo'].includes(f))

for (const file of files) {
  const source = readFileSync(new URL(`../../app/actions/${file}.ts`, import.meta.url), 'utf8')
  for (const part of source.split(/^export async function /m).slice(1)) {
    const name = part.match(/^\w+/)[0]
    if (exempt.includes(name)) continue
    test(`${file}.${name} checks the page's business`, () => assert.match(part, /workspaceFor\(|actorFor\(form\)|\b(act|answer)\(\s*form,/))
  }
}

// Moving between pages keeps the old name and menu on screen, so each page must notice a business switched elsewhere.
const pages = readdirSync(new URL('../../app/app/', import.meta.url), { recursive: true }).filter((file) => file.endsWith('page.tsx') && !file.startsWith('campaigns')) // campaigns shows nothing yet

for (const page of pages) {
  test(`app/app/${page} reloads when it shows another business than the menu`, () => {
    assert.match(readFileSync(new URL(`../../app/app/${page}`, import.meta.url), 'utf8'), /<SameBusiness id=\{/)
  })
}

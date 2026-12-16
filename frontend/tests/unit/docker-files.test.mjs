// The website image must hold every file that is loaded when it starts.
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { test } from 'node:test'

const root = new URL('../../', import.meta.url)
const read = (file) => readFileSync(new URL(file, root), 'utf8')
const starts = ['next.config.mjs', ...['db', 'scripts'].flatMap((d) => readdirSync(new URL(`${d}/`, root)).filter((f) => f.endsWith('.mjs')).map((f) => `${d}/${f}`))]
// What the last stage of the Dockerfile takes from the build.
const copied = [...read('Dockerfile').split(/^FROM /m).at(-1).matchAll(/^COPY .*--from=build.*$/gm)].flatMap((m) =>
  m[0].split(/\s+/).filter((part) => part.startsWith('/app/')).map((part) => part.slice(5)),
)

test('every local file imported at start is in the image', () => {
  for (const file of starts)
    for (const [, from] of read(file).matchAll(/(?:from|import\()\s*['"](\.{1,2}\/[^'"]+)['"]/g)) {
      const needed = path.posix.join(path.posix.dirname(file), from)
      assert.ok(copied.some((c) => needed === c || needed.startsWith(`${c}/`)), `${file} needs ${needed}`)
    }
})

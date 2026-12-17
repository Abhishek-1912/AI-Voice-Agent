// What the AI used on each call, and what it cost at the owner's rates.
import assert from 'node:assert/strict'
import { after, before, describe, test } from 'node:test'
import { start } from './harness.mjs'

let t, owner, a
before(
  async () => {
    t = await start({ OWNER_USER_ID: 'product-owner' })
    a = await t.business('alpha')
    owner = await t.person('boss')
    await t.db.query(`update "user" set email = 'moving-' || email where id = $1`, [owner.userId])
    await t.db.query(
      `insert into "user" select (jsonb_populate_record(u, jsonb_build_object('id', 'product-owner', 'email', $2::text, 'twoFactorEnabled', true))).* from "user" u where id = $1`,
      [owner.userId, owner.email],
    )
    for (const table of ['account', 'session']) await t.db.query(`update "${table}" set "userId" = 'product-owner' where "userId" = $1`, [owner.userId])
    await t.db.query(`delete from "user" where id = $1`, [owner.userId])
    owner.userId = 'product-owner'
  },
  { timeout: 120_000 },
)
after(() => t.stop())

const send = async (body) => {
  const answer = await t.request('/api/internal/voice-events', { method: 'POST', body, headers: { 'X-Voice-Secret': t.secret } })
  assert.equal(answer.status, 200, answer.text)
}
const usage = () => t.rows('select * from ai_usage')
const page = async () => (await t.request('/admin/usage', { cookie: owner.cookie })).text

describe('super admin AI usage', { timeout: 300_000 }, () => {
  test('a finished call keeps what the AI used, once, without trusting odd numbers', async () => {
    const row = await t.savedCall(a)
    const event = t.endedEvent(a, row, {
      seconds: 90,
      usage: { llmIn: 1000, llmOut: 200, ttsCharacters: 500, extra: 'x' },
      providers: { stt: 'sarvam saaras:v4', llm: 'sarvam sarvam-105b', tts: 'sarvam bulbul:v3' },
    })
    await send(event)
    await send(event)
    const kept = await usage()
    assert.equal(kept.length, 1)
    assert.deepEqual([kept[0].workspace_id, kept[0].stt_seconds, kept[0].llm_in, kept[0].llm_out, kept[0].tts_characters, kept[0].llm], [a.id, 90, 1000, 200, 500, 'sarvam sarvam-105b'])

    const other = await t.savedCall(a)
    await send(t.endedEvent(a, other, { seconds: 0, usage: { llmIn: -5, llmOut: 'many', ttsCharacters: 1e12 } }))
    const odd = (await usage()).find((u) => u.session_id === other.session_id)
    assert.deepEqual([odd.llm_in, odd.llm_out, odd.tts_characters], [0, 0, 0])
  })

  test('cost is shown only when the owner has given rates', async () => {
    let text = await page()
    assert.ok(text.includes('Biz alpha') && text.includes('sarvam sarvam-105b') && text.includes('Set your rates'))
    await t.db.query(`insert into platform_settings (key, value) values
      ('COST_STT_PAISE_PER_HOUR', 3600), ('COST_LLM_PAISE_PER_MILLION_TOKENS', 1000000), ('COST_TTS_PAISE_PER_10K_CHARS', 20000)`)
    text = await page()
    // 90 s at ₹36 an hour = 90 paise; 1,200 tokens at ₹10,000 a million = 1,200 paise; 500 characters at ₹200 per 10,000 = 1,000 paise.
    assert.ok(text.includes('₹22.90'), 'estimated cost')
    assert.equal((await t.request('/admin/usage', { cookie: a.cookie })).status, 404)
  })
})

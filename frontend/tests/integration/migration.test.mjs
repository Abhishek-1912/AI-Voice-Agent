// Versioned migrations: upgrading old databases, rolling back, and matching the code.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { after, before, describe, test } from 'node:test'
import { getMigrations } from 'better-auth/db/migration'
import { getTableColumns, getTableName, isTable } from 'drizzle-orm'
import pg from 'pg'
import { configFromCaller, parseConfig } from '../../lib/agents/config.ts'
import { authOptions } from '../../lib/auth-options.ts'
import * as schema from '../../lib/db/schema.ts'
import { createDatabase, FRONTEND } from './harness.mjs'

let database, pool
const migrate = (...args) =>
  execFileSync('node', ['db/migrate.mjs', ...args], { cwd: FRONTEND, env: { ...process.env, DATABASE_URL: database.url }, stdio: 'pipe' }).toString()
const rows = async (q, values) => (await pool.query(q, values)).rows
const user = (id, verified = false) =>
  pool.query(`insert into "user" (id, name, email, "emailVerified", "createdAt", "updatedAt", "businessName") values ($1, $1, $1 || '@example.test', $2, now(), now(), 'Biz')`, [id, verified])
const OLD_GREETING = 'నమస్కారం, నేను AI అసిస్టెంట్‌ని. ఈ కాల్ రికార్డ్ కావచ్చు. మీకు ఎలా సహాయం చేయగలను?'

async function fresh() {
  database = await createDatabase()
  pool = new pg.Pool({ connectionString: database.url })
  // A connection that is still closing is cut when the database is dropped. A failing query still rejects.
  pool.on('error', () => {})
}
async function drop() {
  await pool.end()
  await database.drop()
}

/** What a database from before Sprint 0 holds. */
async function oldData() {
  await user('old')
  await pool.query(`insert into workspaces (owner_id, name) values ('old', 'Biz')`)
  await pool.query(`insert into ai_callers (workspace_id, name, language, greeting, instructions) values (1, 'a', 'Telugu', $1, 'x'), (1, 'b', 'Telugu', 'My own words', 'x')`, [OLD_GREETING])
  await pool.query(`insert into leads (workspace_id, name, phone) values (1, 'L', '+919000000001')`)
  await pool.query(`insert into calls (workspace_id, session_id, lead_id, contact, phone, direction, status, outcome, duration_sec) values (1, '11111111-1111-1111-1111-111111111111', 1, 'c', '—', 'Inbound', 'Completed', 'o', 40), (1, null, 999, 'typed', '—', 'Inbound', 'Busy', 'o', 60)`)
}

describe('upgrading an old database', () => {
  before(async () => {
    await fresh()
    migrate('up', '--to', '000_baseline.sql')
    await oldData()
  })
  after(drop)

  test('keeps data, verifies existing accounts, makes owners members and runs only once', async () => {
    assert.match(migrate('up'), /Applied 001_sprint0_safety\.sql[\s\S]*Applied 002_organizations\.sql[\s\S]*Applied 003_integrity\.sql[\s\S]*Applied 004_deletion\.sql[\s\S]*Applied 005_voice_infrastructure\.sql[\s\S]*Applied 006_plans\.sql[\s\S]*Applied 007_invitation_sends\.sql[\s\S]*Applied 008_hardening\.sql[\s\S]*Applied 009_agents\.sql[\s\S]*Applied 010_knowledge\.sql[\s\S]*Applied 011_skills\.sql[\s\S]*Applied 012_testing\.sql[\s\S]*Applied 013_alerts\.sql[\s\S]*Applied 014_activity\.sql[\s\S]*Applied 015_admin\.sql[\s\S]*Applied 016_wallet\.sql[\s\S]*Applied 017_workflows\.sql[\s\S]*Applied 018_phone_numbers\.sql[\s\S]*Applied 019_low_balance\.sql[\s\S]*Applied 020_outgoing_webhooks\.sql[\s\S]*Applied 021_consent\.sql[\s\S]*Applied 022_suppression\.sql[\s\S]*Applied 023_calling_rules\.sql[\s\S]*Applied 024_calendar_link\.sql[\s\S]*Applied 025_lead_care\.sql[\s\S]*Applied 026_call_results\.sql[\s\S]*Applied 027_call_analysis\.sql[\s\S]*Applied 028_campaigns\.sql[\s\S]*Applied 029_super_admin\.sql[\s\S]*Applied 030_disabled_users\.sql[\s\S]*Applied 031_platform_settings\.sql[\s\S]*Applied 032_ai_usage\.sql[\s\S]*Applied 033_payment_orders\.sql[\s\S]*Applied 034_whatsapp\.sql[\s\S]*Applied 035_crm\.sql[\s\S]*Applied 036_calling_days\.sql[\s\S]*Applied 037_instant_leads\.sql[\s\S]*Applied 038_row_security\.sql[\s\S]*Applied 039_welcome_credit\.sql/)
    assert.deepEqual(await rows('select "emailVerified" from "user"'), [{ emailVerified: true }])
    // Who already had the free credit is remembered, by a hash of the address.
    assert.deepEqual(await rows(`select email_hash from welcome_grants`), await rows(`select encode(sha256('old@example.test'), 'hex') as email_hash`))
    assert.deepEqual((await rows('select state from calls order by id')).map((r) => r.state), ['COMPLETED', null])
    assert.deepEqual((await rows('select seconds from usage_events')).map((r) => r.seconds), [40])
    assert.deepEqual((await rows('select greeting from ai_callers order by id')).map((r) => r.greeting), ['మీకు ఎలా సహాయం చేయగలను?', 'My own words'])
    assert.deepEqual(await rows('select workspace_id, user_id, role from memberships'), [{ workspace_id: 1, user_id: 'old', role: 'owner' }])
    // A call that pointed at a lead that is gone keeps its row and loses the dead link.
    assert.deepEqual((await rows('select lead_id from calls order by id')).map((r) => r.lead_id), [1, null])

    await user('new')
    assert.doesNotMatch(migrate('up'), /Applied/)
    assert.deepEqual(await rows(`select "emailVerified" from "user" where id = 'new'`), [{ emailVerified: false }])
  })

  test('status lists every migration and notices an edited one', async () => {
    assert.match(migrate('status'), /applied\s+000_baseline\.sql[\s\S]*applied\s+003_integrity\.sql/)
    await pool.query(`update schema_migrations set checksum = 'other' where name = '001_sprint0_safety.sql'`)
    assert.match(migrate('status'), /CHANGED\s+001_sprint0_safety\.sql/)
  })

  test('rollback needs --yes, keeps customer rows and can be applied again', async () => {
    assert.throws(() => migrate('down'), /--yes/)
    assert.match(migrate('down', '--yes'), /Rolled back 039_welcome_credit\.sql/)
    assert.match(migrate('down', '--yes'), /Rolled back 038_row_security\.sql/)
    assert.match(migrate('down', '--yes'), /Rolled back 037_instant_leads\.sql/)
    assert.match(migrate('down', '--yes'), /Rolled back 036_calling_days\.sql/)
    assert.match(migrate('down', '--yes'), /Rolled back 035_crm\.sql/)
    assert.match(migrate('down', '--yes'), /Rolled back 034_whatsapp\.sql/)
    assert.match(migrate('down', '--yes'), /Rolled back 033_payment_orders\.sql/)
    assert.match(migrate('down', '--yes'), /Rolled back 032_ai_usage\.sql/)
    assert.match(migrate('down', '--yes'), /Rolled back 031_platform_settings\.sql/)
    assert.match(migrate('down', '--yes'), /Rolled back 030_disabled_users\.sql/)
    assert.match(migrate('down', '--yes'), /Rolled back 029_super_admin\.sql/)
    assert.match(migrate('down', '--yes'), /Rolled back 028_campaigns\.sql/)
    assert.match(migrate('down', '--yes'), /Rolled back 027_call_analysis\.sql/)
    assert.match(migrate('down', '--yes'), /Rolled back 026_call_results\.sql/)
    assert.match(migrate('down', '--yes'), /Rolled back 025_lead_care\.sql/)
    assert.match(migrate('down', '--yes'), /Rolled back 024_calendar_link\.sql/)
    assert.match(migrate('down', '--yes'), /Rolled back 023_calling_rules\.sql/)
    assert.match(migrate('down', '--yes'), /Rolled back 022_suppression\.sql/)
    assert.match(migrate('down', '--yes'), /Rolled back 021_consent\.sql/)
    assert.match(migrate('down', '--yes'), /Rolled back 020_outgoing_webhooks\.sql/)
    assert.match(migrate('down', '--yes'), /Rolled back 019_low_balance\.sql/)
    assert.match(migrate('down', '--yes'), /Rolled back 018_phone_numbers\.sql/)
    assert.match(migrate('down', '--yes'), /Rolled back 017_workflows\.sql/)
    assert.match(migrate('down', '--yes'), /Rolled back 016_wallet\.sql/)
    assert.match(migrate('down', '--yes'), /Rolled back 015_admin\.sql/)
    assert.match(migrate('down', '--yes'), /Rolled back 014_activity\.sql/)
    assert.match(migrate('down', '--yes'), /Rolled back 013_alerts\.sql/)
    assert.match(migrate('down', '--yes'), /Rolled back 012_testing\.sql/)
    assert.match(migrate('down', '--yes'), /Rolled back 011_skills\.sql/)
    assert.match(migrate('down', '--yes'), /Rolled back 010_knowledge\.sql/)
    assert.match(migrate('down', '--yes'), /Rolled back 009_agents\.sql/)
    assert.match(migrate('down', '--yes'), /Rolled back 008_hardening\.sql/)
    assert.match(migrate('down', '--yes'), /Rolled back 007_invitation_sends\.sql/)
    assert.match(migrate('down', '--yes'), /Rolled back 006_plans\.sql/)
    assert.match(migrate('down', '--yes'), /Rolled back 005_voice_infrastructure\.sql/)
    assert.match(migrate('down', '--yes'), /Rolled back 004_deletion\.sql/)
    assert.match(migrate('down', '--yes'), /Rolled back 003_integrity\.sql/)
    assert.match(migrate('down', '--steps', '2', '--yes'), /Rolled back 002[\s\S]*Rolled back 001/)
    assert.match(migrate('status'), /pending\s+001_sprint0_safety\.sql/)
    for (const [table, n] of [['"user"', 2], ['workspaces', 1], ['ai_callers', 2], ['leads', 1], ['calls', 2]]) {
      assert.deepEqual(await rows(`select count(*)::int as n from ${table}`), [{ n }], table)
    }
    assert.throws(() => migrate('down', '--yes'), /cannot be rolled back/)
    migrate('up')
    assert.equal((await rows('select * from memberships')).length, 1)
  })
})

describe('giving existing AI callers their first version', () => {
  const many = Array.from({ length: 15 }, (_, i) => `detail ${i}`).join(', ')
  const before_ = [
    { name: 'Front desk', language: 'English', greeting: 'Hello.', instructions: 'Be polite', collect: 'Name, reason for calling' },
    { name: 'Desk', language: 'Telugu', greeting: 'మీకు?', instructions: 'i', collect: '' },
    { name: 'Busy desk', language: 'Hindi', greeting: 'g', instructions: 'i', collect: ` ${many} ,, ` },
    { name: 'Long list', language: 'Hindi', greeting: 'g', instructions: 'i', collect: 'a,'.repeat(250) },
  ]
  before(async () => {
    await fresh()
    migrate('up', '--to', '008_hardening.sql')
    await user('old')
    await pool.query(`insert into workspaces (owner_id, name) values ('old', 'Biz')`)
    for (const c of before_)
      await pool.query('insert into ai_callers (workspace_id, name, language, greeting, instructions, collect) values (1, $1, $2, $3, $4, $5)', Object.values(c))
    migrate('up')
  })
  after(drop)

  const callers = () =>
    rows(`select a.*, v.number, v.config from ai_callers a join agent_versions v on v.id = a.published_version_id order by a.id`)

  test('each is published as version 1 with exactly what it had', async () => {
    const found = await callers()
    assert.equal(found.length, 4)
    for (const [i, caller] of found.entries()) {
      assert.deepEqual([caller.status, caller.number, caller.greeting], ['published', 1, before_[i].greeting])
      assert.deepEqual(parseConfig(caller.config), { ok: true, config: configFromCaller(before_[i]) })
      assert.deepEqual(caller.draft, caller.config)
    }
  })

  test('a published version cannot be changed', async () => {
    await assert.rejects(pool.query(`update agent_versions set note = 'x'`), /cannot be changed/)
  })

  test('rolling back keeps the callers, and upgrading again works', async () => {
    migrate('down', '--steps', '3', '--yes')
    assert.equal((await rows('select * from ai_callers')).length, 4)
    migrate('up')
    assert.equal((await callers()).length, 4)
  })
})

describe('a new database', () => {
  before(async () => {
    await fresh()
    migrate('up')
  })
  after(drop)

  test('has everything the login library needs', async () => {
    const plan = await getMigrations({ ...authOptions, database: pool })
    assert.deepEqual([plan.toBeCreated, plan.toBeAdded], [[], []])
  })

  test('keeps every table closed to the hosting provider\'s public data interface (row security on, no policies)', async () => {
    // Supabase offers every table in the public schema to the internet through its own API. With row security on and no
    // policy, that interface sees nothing, while this app (which connects as the owner) is unaffected.
    const open = await rows(`select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relkind in ('r', 'p') and not c.relrowsecurity order by 1`)
    assert.deepEqual(open, [])
    assert.deepEqual(await rows(`select tablename from pg_policies where schemaname = 'public'`), [])
  })

  test('matches the table definitions in the code', async () => {
    for (const table of Object.values(schema).filter(isTable)) {
      const name = getTableName(table)
      const inCode = Object.values(getTableColumns(table)).map((c) => c.name).sort()
      const inDatabase = (await rows('select column_name from information_schema.columns where table_name = $1', [name])).map((r) => r.column_name).sort()
      assert.deepEqual(inCode, inDatabase, name)
    }
  })

  test('refuses rows that break the rules, including links to another business', async () => {
    await user('a', true)
    await user('b', true)
    await pool.query(`insert into workspaces (name) values ('A'), ('B')`)
    await pool.query(`insert into leads (workspace_id, name, phone) values (2, 'theirs', '+919000000002')`)
    const lead = (await rows('select id from leads'))[0].id
    const refused = async (query) => assert.rejects(pool.query(query), /violates/, query)
    await refused(`insert into calls (workspace_id, lead_id, contact, phone, direction, status, outcome) values (1, ${lead}, 'x', '—', 'Inbound', 'Completed', 'o')`)
    await refused(`insert into leads (workspace_id, name, phone, stage) values (1, 'x', '1', 'Bogus')`)
    await refused(`insert into leads (workspace_id, name, phone, consent) values (1, 'x', '2', 'Maybe')`)
    await refused(`insert into memberships (workspace_id, user_id, role) values (1, 'a', 'boss')`)
    await refused(`insert into ai_callers (workspace_id, name, language, greeting, instructions) values (1, 'a', 'Klingon', 'g', 'i')`)
    await refused(`update workspaces set closes = opens`)
    await pool.query(`insert into memberships (workspace_id, user_id, role) values (1, 'a', 'owner'), (1, 'b', 'member')`)
    await refused(`insert into memberships (workspace_id, user_id, role) values (1, 'b', 'admin')`)
  })
})

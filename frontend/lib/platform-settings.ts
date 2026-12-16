// What the platform owner set from the dashboard, laid over the server's own settings.
import 'server-only'
import { pool } from '@/lib/db'

export const settingKeys = [
  'CALL_PRICE_PAISE',
  'WELCOME_PAISE',
  'LOW_BALANCE_MINUTES',
  'ORG_DAILY_TEST_MESSAGES',
  'COST_STT_PAISE_PER_HOUR',
  'COST_LLM_PAISE_PER_MILLION_TOKENS',
  'COST_TTS_PAISE_PER_10K_CHARS',
] as const
export type SettingKey = (typeof settingKeys)[number]

export async function storedSettings() {
  const { rows } = await pool.query<{ key: SettingKey; value: number }>('select key, value from platform_settings')
  return Object.fromEntries(rows.map((r) => [r.key, r.value])) as Partial<Record<SettingKey, number>>
}

/** The server's settings with the owner's on top, as text like the environment. */
export async function platformEnv(): Promise<Record<string, string | undefined>> {
  const stored = await storedSettings()
  return { ...process.env, ...Object.fromEntries(Object.entries(stored).map(([k, v]) => [k, String(v)])) }
}

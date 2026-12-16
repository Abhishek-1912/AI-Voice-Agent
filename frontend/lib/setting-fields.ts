// The boxes on the settings screen. Money is typed in rupees and kept in paise.
import type { SettingKey } from '@/lib/platform-settings'

export const settingFields: { name: string; key: SettingKey; label: string; money: boolean; max: number }[] = [
  { name: 'price', key: 'CALL_PRICE_PAISE', label: 'Price of a call minute (rupees)', money: true, max: 100_000 },
  { name: 'welcome', key: 'WELCOME_PAISE', label: 'Free credit for a new business (rupees)', money: true, max: 10_000_000 },
  { name: 'lowMinutes', key: 'LOW_BALANCE_MINUTES', label: 'Warn when a balance pays for fewer minutes than', money: false, max: 100_000 },
  { name: 'testMessages', key: 'ORG_DAILY_TEST_MESSAGES', label: 'Text test messages a business may send each day', money: false, max: 100_000 },
  { name: 'costStt', key: 'COST_STT_PAISE_PER_HOUR', label: 'Your cost: speech to text, rupees per hour', money: true, max: 100_000_000 },
  { name: 'costLlm', key: 'COST_LLM_PAISE_PER_MILLION_TOKENS', label: 'Your cost: AI model, rupees per million tokens', money: true, max: 100_000_000 },
  { name: 'costTts', key: 'COST_TTS_PAISE_PER_10K_CHARS', label: 'Your cost: voice, rupees per 10,000 characters', money: true, max: 100_000_000 },
]

import Link from 'next/link'
import { connection } from 'next/server'
import { PageHeader, Panel } from '@/components/workspace/primitives'
import { aiUsage, type UsageTotals } from '@/lib/admin'
import { rupees } from '@/lib/money'
import { storedSettings } from '@/lib/platform-settings'
import { requireProductOwner } from '@/lib/product-owner'
import { minutes } from '@/lib/usage'

export default async function UsagePage() {
  await connection()
  await requireProductOwner()
  const { businesses, models } = await aiUsage()
  const rates = await storedSettings()
  const stt = rates.COST_STT_PAISE_PER_HOUR
  const llm = rates.COST_LLM_PAISE_PER_MILLION_TOKENS
  const tts = rates.COST_TTS_PAISE_PER_10K_CHARS
  const rated = stt !== undefined && llm !== undefined && tts !== undefined
  // Only with all three rates: a part of the cost would look like the whole of it.
  const cost = (u: UsageTotals) =>
    rated ? rupees(Math.round((u.sttSeconds * stt) / 3600 + ((u.llmIn + u.llmOut) * llm) / 1_000_000 + (u.ttsCharacters * tts) / 10_000)) : null
  const line = (u: UsageTotals) =>
    `${u.calls} calls · ${minutes(u.sttSeconds)} min heard · ${u.llmIn + u.llmOut} tokens · ${u.ttsCharacters} characters spoken`
  const none = <p className="p-10 text-center text-sm text-muted-foreground">No calls have reported usage this month.</p>

  return (
    <>
      <PageHeader title="AI usage" description="This month, from calls. Text tests and call summaries are not counted. Cost is an estimate from your own rates." />
      {!rated && (
        <p className="text-sm">
          <Link href="/admin/settings" className="text-primary hover:underline">Set your rates in Settings</Link> to see cost.
        </p>
      )}
      <Panel title="By provider and model">
        {models.length === 0 && none}
        <ul className="divide-y divide-border">
          {models.map((m) => (
            <li key={`${m.stt}|${m.llm}|${m.tts}`} className="flex flex-col gap-1 px-5 py-3 text-sm">
              <span className="font-medium">{[m.stt, m.llm, m.tts].filter(Boolean).join(' · ') || 'Not reported'}</span>
              <span className="text-muted-foreground">{line(m)}{rated && ` · ${cost(m)}`}</span>
            </li>
          ))}
        </ul>
      </Panel>
      <Panel title="By business">
        {businesses.length === 0 && none}
        <ul className="divide-y divide-border">
          {businesses.map((b) => (
            <li key={b.id} className="flex flex-col gap-1 px-5 py-3 text-sm">
              <Link href={`/admin/businesses/${b.id}`} className="font-medium text-primary hover:underline">{b.name ?? `Deleted business ${b.id}`}</Link>
              <span className="text-muted-foreground">{line(b)}{rated && ` · ${cost(b)}`}</span>
            </li>
          ))}
        </ul>
      </Panel>
    </>
  )
}

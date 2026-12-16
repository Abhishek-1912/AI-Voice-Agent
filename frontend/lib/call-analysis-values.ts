// Pure. The same lists as backend/rules.py and migration 027: anything else from a model is left empty.
export const intents = ['Booking', 'Enquiry', 'Complaint', 'Not interested', 'Other'] as const
export const sentiments = ['Positive', 'Neutral', 'Negative'] as const

export function analysisOf(result: { intent?: unknown; sentiment?: unknown; score?: unknown }) {
  const { intent, sentiment, score } = result
  return {
    intent: intents.find((i) => i === intent) ?? null,
    sentiment: sentiments.find((s) => s === sentiment) ?? null,
    qualityScore: Number.isInteger(score) && (score as number) >= 0 && (score as number) <= 100 ? (score as number) : null,
  }
}

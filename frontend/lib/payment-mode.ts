// Pure, so tests can load it with plain Node. Whether online payment is on, and with real money or not.
export function paymentMode(env: Record<string, string | undefined>): 'test' | 'live' | null {
  const mode = env.PAYMENTS
  if (mode !== 'test' && mode !== 'live') return null
  // Test keys accept made-up cards, so they must never run by accident where real money is expected.
  if (!env.RAZORPAY_KEY_ID?.startsWith(`rzp_${mode}_`) || !env.RAZORPAY_KEY_SECRET || !env.RAZORPAY_WEBHOOK_SECRET) return null
  return mode
}

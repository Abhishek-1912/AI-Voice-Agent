import { fail } from '@/lib/api'
import { jobCounts } from '@/lib/job-counts'
import { fromVoiceService } from '@/lib/voice'

/** The job queue, for a monitoring system. Needs the shared secret. The voice service has /live/metrics. */
export async function GET(request: Request) {
  if (!fromVoiceService(request)) return fail('Not allowed', 403)
  const { byStatus, oldestWaiting } = await jobCounts()
  const lines = byStatus.map((s) => `vaani_jobs{status="${s.status}"} ${s.n}`)
  return new Response([...lines, `vaani_jobs_oldest_waiting_seconds ${oldestWaiting}`, ''].join('\n'), {
    headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' },
  })
}

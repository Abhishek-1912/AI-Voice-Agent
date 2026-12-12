import { envProblems, loadSecretFiles } from '@/lib/env'
import { startJobRunner } from '@/lib/jobs'
import { log } from '@/lib/log'

export function checkSettings() {
  loadSecretFiles(process.env)
  const production = process.env.NODE_ENV === 'production'
  const problems = envProblems(process.env, production)
  if (problems.length === 0) {
    startJobRunner()
    return log('info', 'service.started')
  }
  for (const problem of problems) log(production ? 'error' : 'warn', 'settings.problem', { problem })
  // Better to stop now than to fail on the first customer.
  if (production) process.exit(1)
  startJobRunner()
}

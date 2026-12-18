'use client'

import { ErrorScreen } from '@/components/error-screen'

export default function Error({ error, retry }: { error: Error & { digest?: string }; retry: () => void }) {
  return (
    <main className="flex min-h-dvh flex-col">
      <ErrorScreen error={error} retry={retry} home="/" />
    </main>
  )
}

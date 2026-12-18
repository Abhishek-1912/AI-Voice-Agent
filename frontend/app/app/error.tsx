'use client'

import { ErrorScreen } from '@/components/error-screen'

// Inside the workspace the menu stays on screen.
export default function WorkspaceError({ error, retry }: { error: Error & { digest?: string }; retry: () => void }) {
  return <ErrorScreen error={error} retry={retry} home="/app" />
}

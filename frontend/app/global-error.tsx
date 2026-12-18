'use client'

import './globals.css'
import { ErrorScreen } from '@/components/error-screen'

// Used when the main layout itself fails, so it brings its own page.
export default function GlobalError({ error, retry }: { error: Error & { digest?: string }; retry: () => void }) {
  return (
    <html lang="en" className="bg-background">
      <body className="flex min-h-dvh flex-col font-sans antialiased">
        <title>Something went wrong — UpliftCalls</title>
        <ErrorScreen error={error} retry={retry} home="/" />
      </body>
    </html>
  )
}

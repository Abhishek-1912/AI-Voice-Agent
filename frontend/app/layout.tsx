import { Analytics } from '@vercel/analytics/next'
import type { Metadata, Viewport } from 'next'
import { Geist, Geist_Mono } from 'next/font/google'
import './globals.css'

// Calling these loads the fonts globals.css names; next/font requires the result to be assigned.
/* eslint-disable @typescript-eslint/no-unused-vars */
const _geist = Geist({ subsets: ['latin'] })
const _geistMono = Geist_Mono({ subsets: ['latin'] })
/* eslint-enable @typescript-eslint/no-unused-vars */

export const metadata: Metadata = {
  title: 'Vaani — AI voice assistant for Indian businesses',
  description:
    'An AI voice assistant for your business in Telugu, Hindi and English. Try it in the browser; phone calls are coming.',
  generator: 'v0.app',
}

export const viewport: Viewport = {
  themeColor: '#f4f5f7',
}

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode
}>) {
  return (
    <html lang="en" className="bg-background">
      <body className="font-sans antialiased">
        {children}
        {process.env.NODE_ENV === 'production' && <Analytics />}
      </body>
    </html>
  )
}

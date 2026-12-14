import { Analytics } from '@vercel/analytics/next'
import type { Metadata, Viewport } from 'next'
import { DM_Sans, Geist_Mono, Manrope } from 'next/font/google'
import './globals.css'

const dmSans = DM_Sans({ subsets: ['latin'], variable: '--font-dm-sans' })
const manrope = Manrope({ subsets: ['latin'], variable: '--font-manrope' })
const geistMono = Geist_Mono({ subsets: ['latin'], variable: '--font-geist-mono' })

export const metadata: Metadata = {
  title: 'UpliftCalls — AI voice assistant for Indian businesses',
  description:
    'An AI voice assistant for your business in Telugu, Hindi and English. Try it in the browser; phone calls are coming.',
  generator: 'v0.app',
}

export const viewport: Viewport = {
  themeColor: '#f6f7fb',
}

// Runs while the page is still loading, so a saved dark choice never flashes light first.
const applyTheme = "try{if(localStorage.getItem('theme')==='dark')document.documentElement.classList.add('dark')}catch(e){}"

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode
}>) {
  return (
    <html lang="en" suppressHydrationWarning className={`bg-background ${dmSans.variable} ${manrope.variable} ${geistMono.variable}`}>
      <body className="font-sans antialiased">
        <script dangerouslySetInnerHTML={{ __html: applyTheme }} />
        {children}
        {process.env.NODE_ENV === 'production' && <Analytics />}
      </body>
    </html>
  )
}

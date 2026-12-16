import type { MetadataRoute } from 'next'
import { connection } from 'next/server'

// Only pages anyone may open.
const pages = ['', '/features', '/pricing', '/contact', '/signup', '/terms', '/privacy', '/refund']

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  // The address is known when the site runs, not when it is built.
  await connection()
  const site = (process.env.BETTER_AUTH_URL || 'http://localhost:3000').replace(/\/$/, '')
  return pages.map((path) => ({ url: `${site}${path}` }))
}

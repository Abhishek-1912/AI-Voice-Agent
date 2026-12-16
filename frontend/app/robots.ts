import type { MetadataRoute } from 'next'
import { connection } from 'next/server'

export default async function robots(): Promise<MetadataRoute.Robots> {
  await connection()
  const site = (process.env.BETTER_AUTH_URL || 'http://localhost:3000').replace(/\/$/, '')
  return { rules: { userAgent: '*', allow: '/', disallow: ['/app', '/admin', '/account', '/invite', '/api/'] }, sitemap: `${site}/sitemap.xml` }
}

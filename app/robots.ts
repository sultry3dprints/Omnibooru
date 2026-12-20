import type { MetadataRoute } from 'next'
import { SITE_URL } from '@/lib/seo'

/**
 * Served at /robots.txt.
 *
 * The API routes are disallowed for a practical reason rather than a secretive
 * one: they return JSON that would be indexed as content, they cost an upstream
 * request each, and a crawler walking /api/media would pull image bytes through
 * this server all day. Nothing there is a page.
 */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: '*',
        allow: '/',
        disallow: [
          '/api/',
          // The feed's own query strings: infinite permutations of someone
          // else's media, which is textbook thin content. The pages that
          // describe the tool are what should rank.
          '/?q=',
          '/?tags=',
        ],
      },
    ],
    sitemap: `${SITE_URL}/sitemap.xml`,
    host: SITE_URL,
  }
}

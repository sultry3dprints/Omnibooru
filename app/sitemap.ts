import type { MetadataRoute } from 'next'
import { BOORUS, type BooruId } from '@/lib/boorus'
import { SITE_URL, sitePath } from '@/lib/seo'

/**
 * Served at /sitemap.xml — fourteen URLs, and that is the correct number.
 *
 * The temptation is to generate thousands of tag-combination URLs. Doing so
 * would list pages whose content is other people's images, which search engines
 * classify as scraped or thin and demote the whole domain for. A short sitemap
 * of pages that were actually written is worth more than a large one of pages
 * that were not.
 */
export default function sitemap(): MetadataRoute.Sitemap {
  const now = new Date()

  return [
    { url: SITE_URL, lastModified: now, changeFrequency: 'weekly', priority: 1 },
    { url: `${SITE_URL}/sites`, lastModified: now, changeFrequency: 'monthly', priority: 0.8 },
    ...(Object.keys(BOORUS) as BooruId[]).map((id) => ({
      url: `${SITE_URL}${sitePath(id)}`,
      lastModified: now,
      changeFrequency: 'monthly' as const,
      priority: 0.6,
    })),
  ]
}

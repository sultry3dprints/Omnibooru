import { NextResponse, type NextRequest } from 'next/server'
import { isBooruId } from '@/lib/boorus'
import { decodeCredentials, fetchTags } from '@/lib/booru-server'
import { cache, cacheKey } from '@/lib/cache'
import { allow, clientKey } from '@/lib/rate-limit'

export const runtime = 'nodejs'

/**
 * GET /api/tags?booru=gelbooru&q=blue_&page=0&limit=14
 *
 * Tag autocomplete and browsing, with post counts. Best-effort by design: a site
 * that is rate limiting returns an empty list rather than an error, so typing is
 * never interrupted. With no `q` it lists the most-used tags.
 *
 * This is the noisiest endpoint in the app — it fires while the user types — so
 * it is cached hard. Tag counts move slowly and a prefix is asked for over and
 * over by different people, which makes the hit rate here very high.
 */

const TTL = Number(process.env.BOORU_TAGS_TTL ?? 21_600)
const RATE_LIMIT = Number(process.env.BOORU_CLIENT_TAG_RATE ?? 240)
const RATE_WINDOW = 60_000

export async function GET(request: NextRequest) {
  const sp = request.nextUrl.searchParams
  const booru = sp.get('booru') ?? ''
  const q = (sp.get('q') ?? '').trim().toLowerCase()
  const browse = sp.get('browse') === '1'

  if (!isBooruId(booru)) return NextResponse.json({ tags: [] })
  // Autocomplete needs two characters; browsing may start empty.
  if (!browse && q.length < 2) return NextResponse.json({ tags: [] })

  // Typing is bursty, so the ceiling is high; anyone past it is not typing.
  const verdict = allow(`t:${clientKey(request.headers)}`, RATE_LIMIT, RATE_WINDOW)
  if (!verdict.ok) return NextResponse.json({ tags: [] }, { headers: { 'Retry-After': String(verdict.retryAfter) } })

  const page = Number(sp.get('page') ?? 0)
  const limit = Number(sp.get('limit') ?? 14)
  const proxy = sp.get('proxy')

  const params = {
    booru,
    term: q,
    page: Number.isFinite(page) ? page : 0,
    limit: Number.isFinite(limit) ? limit : 14,
    credentials: decodeCredentials(request.headers.get('x-booru-auth')),
    proxy,
  }

  // No auth scope: tag names and counts are public on every site here.
  const key = cacheKey('tags', { booru, q, page: params.page, limit: params.limit, proxy: proxy ?? undefined })

  const { value, state } = await cache.swr(
    key,
    // A long stale window matters more than freshness: it means a site being
    // slow or down never shows up as an empty dropdown.
    { ttl: TTL, staleFor: TTL * 4, negativeTtl: 30 },
    () => fetchTags(params),
  )

  return NextResponse.json(
    { tags: value },
    {
      headers: {
        'Cache-Control': `public, s-maxage=${TTL}, stale-while-revalidate=${TTL * 4}`,
        'X-Cache': state,
      },
    },
  )
}

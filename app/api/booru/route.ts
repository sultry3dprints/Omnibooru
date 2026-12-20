import { NextResponse, type NextRequest } from 'next/server'
import { isBooruId } from '@/lib/boorus'
import { BooruError, MAX_LIMIT, decodeCredentials, fetchPosts } from '@/lib/booru-server'
import { cache, cacheKey } from '@/lib/cache'
import { BusyError, CircuitOpenError, allow, clientKey } from '@/lib/rate-limit'

export const runtime = 'nodejs'

/**
 * GET /api/booru?booru=gelbooru&tags=blue_sky+-comic&page=0&limit=40&proxy=…
 *
 * The browser never talks to the booru directly: this route holds the server's
 * API credentials, sidesteps CORS, and returns already-normalised posts.
 *
 * Credentials the user saved in their own browser arrive in the `x-booru-auth`
 * header (base64url JSON) rather than the query string, so they stay out of
 * URLs, access logs and the browser history. The server's .env values win by
 * default — see resolveCredentials().
 *
 * Every visitor's request leaves this server from one IP, so two layers sit in
 * front of the booru: a shared answer cache keyed on the query (lib/cache.ts)
 * and a per-site token bucket (lib/rate-limit.ts). The inbound limit below is
 * only there to stop one client spending the whole upstream budget.
 */

const TTL = Number(process.env.BOORU_CACHE_TTL ?? 60)
const STALE_FOR = Number(process.env.BOORU_CACHE_STALE ?? 600)
const RATE_LIMIT = Number(process.env.BOORU_CLIENT_RATE ?? 90)
const RATE_WINDOW = 60_000

/**
 * Cache scope for a request's credentials.
 *
 * Listings are public content, so by default everyone shares one cached answer
 * and the hit rate is as high as it can be. Authenticated requests get their own
 * scope, because on Danbooru-family sites a logged-in user sees posts an
 * anonymous one does not — mixing those would show restricted posts to
 * visitors who did not ask for them. Set BOORU_CACHE_STRICT_AUTH=1 to give every
 * distinct credential its own scope instead (correct for per-user blacklists,
 * far fewer cache hits).
 */
function authScope(header: string | null): string {
  if (!header) return 'anon'
  if (process.env.BOORU_CACHE_STRICT_AUTH !== '1') return 'auth'
  let hash = 0
  for (let i = 0; i < header.length; i++) hash = (Math.imul(31, hash) + header.charCodeAt(i)) | 0
  return `u${(hash >>> 0).toString(36)}`
}

export async function GET(request: NextRequest) {
  const sp = request.nextUrl.searchParams
  const booru = sp.get('booru') ?? ''

  if (!isBooruId(booru)) {
    return NextResponse.json({ error: `Unknown booru "${booru}"` }, { status: 400 })
  }

  const verdict = allow(clientKey(request.headers), RATE_LIMIT, RATE_WINDOW)
  if (!verdict.ok) {
    return NextResponse.json(
      { error: 'Too many requests from this address. Slow down for a moment.' },
      { status: 429, headers: { 'Retry-After': String(verdict.retryAfter) } },
    )
  }

  const page = Number(sp.get('page') ?? 0)
  const limit = Number(sp.get('limit') ?? 40)
  const auth = request.headers.get('x-booru-auth')

  const params = {
    booru,
    tags: (sp.get('tags') ?? '').trim(),
    page: Number.isFinite(page) ? page : 0,
    limit: Number.isFinite(limit) ? Math.min(limit, MAX_LIMIT) : 40,
    proxy: sp.get('proxy'),
    credentials: decodeCredentials(auth),
  }

  const key = cacheKey('posts', {
    booru,
    tags: params.tags,
    page: params.page,
    limit: params.limit,
    proxy: params.proxy ?? undefined,
    scope: authScope(auth),
  })

  try {
    const { value, state } = await cache.swr(key, { ttl: TTL, staleFor: STALE_FOR, negativeTtl: 15 }, () =>
      fetchPosts(params),
    )

    return NextResponse.json(value, {
      headers: {
        // Shared caches may keep this too: the answer does not depend on who asked.
        'Cache-Control': `public, s-maxage=${TTL}, stale-while-revalidate=${STALE_FOR}`,
        'X-Cache': state,
        'X-RateLimit-Remaining': String(verdict.remaining),
      },
    })
  } catch (error) {
    const status =
      error instanceof BooruError || error instanceof BusyError || error instanceof CircuitOpenError
        ? error.status
        : 500
    const message = error instanceof Error ? error.message : 'Unexpected error'
    return NextResponse.json({ error: message }, { status, headers: { 'Cache-Control': 'no-store' } })
  }
}

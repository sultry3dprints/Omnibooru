import { NextResponse, type NextRequest } from 'next/server'
import { isAllowedMediaHost, mediaHeaders } from '@/lib/booru-server'
import { allow, clientKey } from '@/lib/rate-limit'

export const runtime = 'nodejs'
// The body is streamed straight through; nothing here should be pre-rendered.
export const dynamic = 'force-dynamic'

/**
 * GET /api/media/<base64url of the absolute booru media url>
 *
 * Pass-through for images and video. Three jobs:
 *   1. Send a Referer the CDN accepts — img3.gelbooru.com answers 403 to
 *      hotlinked requests, which is why <img src> stays blank while the API
 *      request itself works.
 *   2. Keep byte-range requests intact. <video> asks for ranges and needs the
 *      206 status *plus* the Content-Range header echoed back, otherwise the
 *      player shows controls and never plays.
 *   3. Be addressable without a query string, so next/image can optimise it as
 *      a local source (see optimisedSrc() in lib/settings.tsx).
 *
 * Hosts are allow-listed, so this can never be used as an open proxy.
 *
 * Most sites are not routed through here at all — their CDNs serve cross-origin,
 * so the browser loads them directly and this server sends no image bytes. What
 * remains is Gelbooru plus anyone who turned the proxy on by hand, which is the
 * only path where bandwidth is billed to you. Hence the per-client ceiling
 * below: a scraper pointed at this route is the one thing that can produce a
 * large bill.
 */

const RATE_LIMIT = Number(process.env.BOORU_CLIENT_MEDIA_RATE ?? 600)
const RATE_WINDOW = 60_000

export async function GET(request: NextRequest, ctx: { params: Promise<{ src: string }> }) {
  const { src } = await ctx.params

  const verdict = allow(`m:${clientKey(request.headers)}`, RATE_LIMIT, RATE_WINDOW)
  if (!verdict.ok) {
    return NextResponse.json(
      { error: 'Too many media requests from this address.' },
      { status: 429, headers: { 'Retry-After': String(verdict.retryAfter) } },
    )
  }

  let url: URL
  try {
    url = new URL(decodeSrc(src))
  } catch {
    return NextResponse.json({ error: 'Invalid media reference' }, { status: 400 })
  }

  if (url.protocol !== 'https:' || !isAllowedMediaHost(url.hostname)) {
    return NextResponse.json({ error: `Host not allowed: ${url.hostname}` }, { status: 403 })
  }

  const range = request.headers.get('range')

  let upstream: Response
  try {
    upstream = await fetch(url, {
      headers: {
        ...mediaHeaders(url.toString()),
        ...(range ? { Range: range } : {}),
        ...passThrough(request, ['if-none-match', 'if-modified-since']),
      },
      // Next's data cache caps bodies at ~2 MB; originals and video are larger.
      cache: 'no-store',
      redirect: 'follow',
    })
  } catch (error) {
    return NextResponse.json({ error: `Upstream unreachable: ${(error as Error).message}` }, { status: 502 })
  }

  if (upstream.status === 304) {
    return new Response(null, { status: 304, headers: { 'Cache-Control': CACHE } })
  }

  if (!upstream.ok && upstream.status !== 206) {
    return NextResponse.json({ error: `Upstream ${upstream.status}` }, { status: upstream.status })
  }

  const headers = new Headers({
    'Content-Type': upstream.headers.get('content-type') ?? 'application/octet-stream',
    'Cache-Control': CACHE,
    // Only advertise ranges when the origin actually served or accepted one.
    'Accept-Ranges': upstream.headers.get('accept-ranges') ?? (upstream.status === 206 ? 'bytes' : 'none'),
  })

  for (const name of ['content-length', 'content-range', 'etag', 'last-modified'] as const) {
    const value = upstream.headers.get(name)
    if (value) headers.set(name, value)
  }

  return new Response(upstream.body, { status: upstream.status, headers })
}

export async function HEAD(request: NextRequest, ctx: { params: Promise<{ src: string }> }) {
  const res = await GET(request, ctx)
  return new Response(null, { status: res.status, headers: res.headers })
}

const CACHE = 'public, max-age=86400, stale-while-revalidate=604800'

function decodeSrc(segment: string): string {
  const raw = decodeURIComponent(segment)
  if (/^https?:\/\//i.test(raw)) return raw
  return Buffer.from(raw.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8')
}

function passThrough(request: NextRequest, names: string[]): Record<string, string> {
  const out: Record<string, string> = {}
  for (const name of names) {
    const value = request.headers.get(name)
    if (value) out[name] = value
  }
  return out
}

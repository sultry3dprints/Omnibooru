import { NextResponse, type NextRequest } from 'next/server'
import { isAllowedMediaHost, mediaHeaders } from '@/lib/booru-server'
import { allow, chargeBytes, clientKey, openStreams, overBudget, releaseSlot, waitForSlot } from '@/lib/rate-limit'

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
 * **This route is the whole bandwidth bill.** Every other site's CDN serves
 * cross-origin, so the browser loads those directly and this server sends no
 * image bytes at all. Gelbooru checks the Referer, so Gelbooru alone is proxied
 * — which is why it looks like the expensive site. It is not fetching more data
 * than the others; it is the only one whose data passes through here.
 *
 * Three defences, in the order they matter:
 *   immutable caching   the URLs are content-addressed, so a cached copy is
 *                       valid forever — this is what stops the bytes recurring
 *   a byte budget       because a request-count ceiling means nothing when one
 *                       request can be a 50 MB video
 *   a concurrency cap   because a hundred paused videos are a hundred sockets
 */

const RATE_LIMIT = Number(process.env.BOORU_CLIENT_MEDIA_RATE ?? 600)
const RATE_WINDOW = 60_000

/** Bytes per client per minute. 512 MB is far past normal browsing. */
const BYTE_BUDGET = Number(process.env.BOORU_CLIENT_MEDIA_BYTES ?? 512 * 1024 * 1024)

/** Simultaneous proxied streams per client, and across the whole server. */
const CLIENT_STREAMS = Number(process.env.BOORU_CLIENT_STREAMS ?? 24)
const TOTAL_STREAMS = Number(process.env.BOORU_TOTAL_STREAMS ?? 240)

/** How long a request may queue for a stream slot before giving up. */
const SLOT_WAIT_MS = 20_000

/**
 * Simultaneous fetches to any one image host. Gelbooru's CDN answers 429 when
 * one IP opens dozens of connections at once — which a scrolled-in grid does,
 * and which is why a single post in the viewer loads while the grid does not.
 * Fewer, queued connections get everything through; a burst gets nothing.
 */
const UPSTREAM_PER_HOST = Number(process.env.BOORU_MEDIA_UPSTREAM_PER_HOST ?? 6)

export async function GET(request: NextRequest, ctx: { params: Promise<{ src: string }> }) {
  const { src } = await ctx.params
  const client = clientKey(request.headers)

  // next/image fetches this route from inside the server with no forwarding
  // headers, so every visitor's optimised image arrives as 'local'. Per-client
  // limits there would make all users share one client's allowance — which is
  // exactly what starved Gelbooru grids. The real visitor was already limited
  // at /_next/image; only the server-wide cap applies here.
  const internal = client === 'local'
  const slotKey = internal ? 'm:internal' : `m:${client}`

  const verdict = internal ? { ok: true, retryAfter: 0 } : allow(`m:${client}`, RATE_LIMIT, RATE_WINDOW)
  if (!verdict.ok) {
    return NextResponse.json(
      { error: 'Too many media requests from this address.' },
      { status: 429, headers: { 'Retry-After': String(verdict.retryAfter) } },
    )
  }

  if (!internal && overBudget(`m:${client}`, BYTE_BUDGET)) {
    return NextResponse.json(
      { error: 'Transfer limit reached for this address. Try again in a minute.' },
      { status: 429, headers: { 'Retry-After': '60' } },
    )
  }

  // Server-wide first: under a real spike this is what protects the box, and
  // refusing here is better than everyone getting a stalled connection.
  if (openStreams() >= TOTAL_STREAMS) {
    return NextResponse.json({ error: 'Server busy. Try again shortly.' }, { status: 503, headers: { 'Retry-After': '5' } })
  }

  // Queue rather than refuse: a scrolled-in page of 40 images should arrive a
  // little staggered, not as 32 errors.
  if (!(await waitForSlot(slotKey, internal ? TOTAL_STREAMS : CLIENT_STREAMS, SLOT_WAIT_MS))) {
    return NextResponse.json(
      { error: 'Too many downloads at once from this address.' },
      { status: 429, headers: { 'Retry-After': '5' } },
    )
  }

  let released = false
  let upKey: string | null = null
  const release = () => {
    if (released) return
    released = true
    releaseSlot(slotKey)
    if (upKey) releaseSlot(upKey)
  }

  try {
    let url: URL
    try {
      url = new URL(decodeSrc(src))
    } catch {
      release()
      return NextResponse.json({ error: 'Invalid media reference' }, { status: 400 })
    }

    if (url.protocol !== 'https:' || !isAllowedMediaHost(url.hostname)) {
      release()
      return NextResponse.json({ error: `Host not allowed: ${url.hostname}` }, { status: 403 })
    }

    if (!(await waitForSlot(`up:${url.hostname}`, UPSTREAM_PER_HOST, SLOT_WAIT_MS))) {
      release()
      return NextResponse.json({ error: 'Image host busy.' }, { status: 503, headers: { 'Retry-After': '3' } })
    }
    upKey = `up:${url.hostname}`

    const range = request.headers.get('range')

    let upstream: Response
    try {
      upstream = await fetchWithRetry(url, {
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
      release()
      return NextResponse.json({ error: `Upstream unreachable: ${(error as Error).message}` }, { status: 502 })
    }

    const cache = cacheControl(url.pathname)

    if (upstream.status === 304) {
      release()
      return new Response(null, { status: 304, headers: { 'Cache-Control': cache } })
    }

    if (!upstream.ok && upstream.status !== 206) {
      release()
      return NextResponse.json(
        { error: `Upstream ${upstream.status}` },
        {
          status: upstream.status,
          headers: { 'Cache-Control': 'no-store', ...(upstream.status === 429 ? { 'Retry-After': '3' } : {}) },
        },
      )
    }

    const headers = new Headers({
      'Content-Type': upstream.headers.get('content-type') ?? 'application/octet-stream',
      'Cache-Control': cache,
      // Only advertise ranges when the origin actually served or accepted one.
      'Accept-Ranges': upstream.headers.get('accept-ranges') ?? (upstream.status === 206 ? 'bytes' : 'none'),
    })

    for (const name of ['content-length', 'content-range', 'etag', 'last-modified'] as const) {
      const value = upstream.headers.get(name)
      if (value) headers.set(name, value)
    }

    return new Response(meter(upstream.body, `m:${client}`, release), { status: upstream.status, headers })
  } catch (error) {
    release()
    throw error
  }
}

export async function HEAD(request: NextRequest, ctx: { params: Promise<{ src: string }> }) {
  const res = await GET(request, ctx)
  // Drain rather than drop: an unread body holds its slot until GC.
  await res.arrayBuffer().catch(() => {})
  return new Response(null, { status: res.status, headers: res.headers })
}

/**
 * Booru file URLs are content-addressed: the filename is the MD5 of the bytes
 * (`.../images/ab/cd/abcdef0123....jpg`, `thumbnail_abcdef....jpg`). A different
 * file gets a different URL, always — so a cached copy can never go stale, and
 * `immutable` is not a gamble but a statement of fact.
 *
 * This is the single most valuable line in the file. At one day, a CDN in front
 * of this server re-fetches every image daily for no reason; at a year with
 * `immutable`, it fetches each one **once, ever**. For the only site that is
 * actually proxied — Gelbooru — that turns a recurring bandwidth cost into a
 * one-off. Put Cloudflare in front and the marginal cost approaches zero.
 */
function cacheControl(pathname: string): string {
  return /[0-9a-f]{32}/i.test(pathname)
    ? 'public, max-age=31536000, immutable'
    : // No hash in the path: could in principle be replaced, so keep it short.
      'public, max-age=86400, stale-while-revalidate=604800'
}

/**
 * Count what actually goes out, and free the slot when the body ends.
 *
 * Content-Length would be simpler but lies often enough to matter: it is absent
 * on chunked responses and wrong on a connection the client abandons halfway.
 * Metering the stream charges for bytes genuinely sent.
 */
function meter(body: ReadableStream<Uint8Array> | null, key: string, done: () => void): ReadableStream<Uint8Array> | null {
  if (!body) {
    done()
    return null
  }

  const reader = body.getReader()
  let sent = 0
  let settled = false

  // Written as a ReadableStream rather than a TransformStream because only this
  // form has a `cancel` hook — and the client disconnecting mid-download is the
  // case that matters. Without it, a user closing ten tabs of video leaks ten
  // slots until garbage collection notices.
  const settle = () => {
    if (settled) return
    settled = true
    chargeBytes(key, sent)
    done()
  }

  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        const { done: finished, value } = await reader.read()
        if (finished) {
          settle()
          controller.close()
          return
        }
        sent += value.byteLength
        controller.enqueue(value)
      } catch (error) {
        settle()
        controller.error(error)
      }
    },
    cancel(reason) {
      settle()
      return reader.cancel(reason)
    },
  })
}

/**
 * Retry a throttled image host a few times before passing the refusal on. A 429
 * from the CDN usually clears within a second or two, and absorbing it here
 * means the browser sees a slow image rather than a broken one.
 */
async function fetchWithRetry(url: URL, init: RequestInit): Promise<Response> {
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(url, init)
    if ((res.status !== 429 && res.status !== 503) || attempt >= 3) return res

    const after = Number(res.headers.get('retry-after'))
    const wait = Number.isFinite(after) && after > 0 ? Math.min(after * 1000, 8000) : 700 * 2 ** attempt
    await res.body?.cancel().catch(() => {})
    await new Promise((resolve) => setTimeout(resolve, wait))
  }
}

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

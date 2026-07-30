/**
 * Two limiters, pointing in opposite directions.
 *
 *   outbound  A token bucket per site, capping how fast *this server* talks to
 *             it. The booru sees one IP for every visitor you have, so a traffic
 *             spike must never become a rate-limit violation: excess requests
 *             wait in a short queue instead. A visitor waiting 200 ms is fine;
 *             an IP ban is not.
 *
 *   inbound   A sliding window per client IP, so one script cannot spend the
 *             whole upstream budget and get everyone else blocked.
 *
 * Both are in-process. On one VPS that is exactly right; behind several
 * instances, divide the outbound rates by the instance count (or move the
 * buckets to Redis).
 */

import type { BooruId } from './boorus'

/* ── outbound: one bucket per site ───────────────────────────────────────── */

class TokenBucket {
  private tokens: number
  private last = Date.now()
  private waiting: (() => void)[] = []
  private timer: ReturnType<typeof setTimeout> | null = null

  constructor(
    /** Sustained requests per second. */
    private rate: number,
    /** How many may go at once after an idle period. */
    private burst: number,
    /** Beyond this many waiters, shed load rather than queue forever. */
    private maxQueue = 120,
  ) {
    this.tokens = burst
  }

  private refill() {
    const now = Date.now()
    this.tokens = Math.min(this.burst, this.tokens + ((now - this.last) / 1000) * this.rate)
    this.last = now
  }

  /** Resolves when this request is allowed to leave. Rejects only when swamped. */
  take(): Promise<void> {
    this.refill()

    if (this.tokens >= 1 && this.waiting.length === 0) {
      this.tokens -= 1
      return Promise.resolve()
    }

    if (this.waiting.length >= this.maxQueue) {
      return Promise.reject(new BusyError())
    }

    return new Promise<void>((resolve) => {
      this.waiting.push(resolve)
      this.schedule()
    })
  }

  private schedule() {
    if (this.timer || this.waiting.length === 0) return
    this.refill()
    const wait = Math.max(0, ((1 - this.tokens) / this.rate) * 1000)

    this.timer = setTimeout(() => {
      this.timer = null
      this.refill()
      while (this.tokens >= 1 && this.waiting.length > 0) {
        this.tokens -= 1
        this.waiting.shift()?.()
      }
      this.schedule()
    }, Math.min(wait, 1000))

    this.timer.unref?.()
  }

  get queued() {
    return this.waiting.length
  }
}

export class BusyError extends Error {
  readonly status = 503
  constructor() {
    super('That site is busy right now — try again in a moment.')
    this.name = 'BusyError'
  }
}

/**
 * Deliberately below each site's documented ceiling, because the ceiling is
 * where enforcement starts, not where it is safe to sit. e621 publishes 2 req/s
 * and means it; Danbooru publishes 10. The rest are unpublished, so these are
 * conservative guesses that have never drawn attention.
 */
const RATES: Partial<Record<BooruId, [rate: number, burst: number]>> = {
  e621: [1, 2],
  e926: [1, 2],
  danbooru: [4, 8],
  gelbooru: [4, 8],
  rule34: [4, 8],
}

const DEFAULT_RATE: [number, number] = [3, 6]

const store = globalThis as typeof globalThis & {
  __omniBuckets?: Map<string, TokenBucket>
  __omniClients?: Map<string, number[]>
}

const buckets: Map<string, TokenBucket> = (store.__omniBuckets ??= new Map<string, TokenBucket>())

function bucketFor(booru: BooruId): TokenBucket {
  let bucket = buckets.get(booru)
  if (!bucket) {
    const [rate, burst] = RATES[booru] ?? DEFAULT_RATE
    bucket = new TokenBucket(rate, burst)
    buckets.set(booru, bucket)
  }
  return bucket
}

/** Wait for this site's turn. Every upstream request goes through here. */
export function acquire(booru: BooruId): Promise<void> {
  return bucketFor(booru).take()
}

export function outboundQueues(): Record<string, number> {
  const out: Record<string, number> = {}
  for (const [id, bucket] of buckets) if (bucket.queued > 0) out[id] = bucket.queued
  return out
}

/* ── inbound: sliding window per client ──────────────────────────────────── */

const clients: Map<string, number[]> = (store.__omniClients ??= new Map<string, number[]>())
let lastSweep = Date.now()

export interface Verdict {
  ok: boolean
  remaining: number
  /** Seconds to wait, for the Retry-After header. */
  retryAfter: number
}

/**
 * Allow `limit` requests per `windowMs` for one client. Generous by design: the
 * cache absorbs normal browsing, so anyone who trips this is not reading posts.
 */
export function allow(key: string, limit: number, windowMs: number): Verdict {
  const now = Date.now()

  // Drop idle clients occasionally, so the map cannot grow without bound.
  if (now - lastSweep > 60_000) {
    for (const [id, hits] of clients) {
      if (hits.length === 0 || hits[hits.length - 1] < now - windowMs) clients.delete(id)
    }
    lastSweep = now
  }

  const hits = (clients.get(key) ?? []).filter((t: number) => t > now - windowMs)

  if (hits.length >= limit) {
    clients.set(key, hits)
    return { ok: false, remaining: 0, retryAfter: Math.max(1, Math.ceil((hits[0] + windowMs - now) / 1000)) }
  }

  hits.push(now)
  clients.set(key, hits)
  return { ok: true, remaining: limit - hits.length, retryAfter: 0 }
}

/**
 * The caller's identity for rate-limiting. Behind nginx or a CDN the socket
 * address is the proxy's, so trust the forwarded header — set it in your reverse
 * proxy and do not expose the app port directly.
 */
export function clientKey(headers: Headers): string {
  const forwarded = headers.get('x-forwarded-for')?.split(',')[0]?.trim()
  return forwarded || headers.get('x-real-ip') || headers.get('cf-connecting-ip') || 'local'
}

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
  __all34Buckets?: Map<string, TokenBucket>
  __all34Clients?: Map<string, number[]>
  __all34Bytes?: Map<string, { bytes: number; since: number }>
  __all34Breakers?: Map<string, Breaker>
  __all34Slots?: Map<string, number>
}

const buckets: Map<string, TokenBucket> = (store.__all34Buckets ??= new Map<string, TokenBucket>())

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

const clients: Map<string, number[]> = (store.__all34Clients ??= new Map<string, number[]>())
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

/* ── byte budget ────────────────────────────────────────────────────── */

/**
 * Counting requests is the wrong unit for media.
 *
 * A 600-request-per-minute ceiling sounds strict until one of those requests is
 * a 50 MB video: the same allowance is then 30 GB a minute from a single
 * address. What actually costs money is bytes, so bytes are what is counted.
 *
 * Charged *after* the body has streamed, because the size is not known up front
 * for a chunked response — so a client can always overshoot by one file, and the
 * next request is the one refused. That is the right trade: refusing mid-stream
 * would corrupt a download that was already half sent.
 */
const ledger = (store.__all34Bytes ??= new Map<string, { bytes: number; since: number }>())

const BYTE_WINDOW = 60_000

/** Add to a client's tally. Called once a response body has finished. */
export function chargeBytes(key: string, bytes: number) {
  const now = Date.now()
  const entry = ledger.get(key)
  if (!entry || now - entry.since > BYTE_WINDOW) {
    ledger.set(key, { bytes, since: now })
    return
  }
  entry.bytes += bytes
}

/** True when this client has already had its allowance this minute. */
export function overBudget(key: string, limitBytes: number): boolean {
  const entry = ledger.get(key)
  if (!entry) return false
  if (Date.now() - entry.since > BYTE_WINDOW) {
    ledger.delete(key)
    return false
  }
  return entry.bytes >= limitBytes
}

/* ── concurrency slots ──────────────────────────────────────────────── */

/**
 * A cap on *simultaneous* proxied streams, which the rate limit does not give
 * you: a hundred paused videos are a hundred open sockets and a hundred buffers,
 * all opened within the allowance and all still held a minute later. This is the
 * limit that keeps memory flat under a traffic spike.
 */
const slots = (store.__all34Slots ??= new Map<string, number>())
const slotWaiters = new Map<string, (() => void)[]>()

export function takeSlot(key: string, max: number): boolean {
  const used = slots.get(key) ?? 0
  if (used >= max) return false
  slots.set(key, used + 1)
  return true
}

/**
 * Wait for a slot instead of refusing. An infinite-scroll page asks for 40
 * images at once over HTTP/2; refusing everything past the cap turns a full page
 * into 429s, and the card's fallback retries straight into the same wall. A
 * short queue just lets them arrive a moment later. Resolves false only when the
 * wait times out.
 */
export function waitForSlot(key: string, max: number, timeoutMs: number): Promise<boolean> {
  if (takeSlot(key, max)) return Promise.resolve(true)

  return new Promise<boolean>((resolve) => {
    const queue = slotWaiters.get(key) ?? []
    let done = false

    const wake = () => {
      if (done) return
      done = true
      clearTimeout(timer)
      // The releaser hands its slot straight over, so the count is unchanged.
      resolve(true)
    }

    const timer = setTimeout(() => {
      if (done) return
      done = true
      const list = slotWaiters.get(key)
      const at = list?.indexOf(wake) ?? -1
      if (list && at >= 0) list.splice(at, 1)
      resolve(false)
    }, timeoutMs)
    timer.unref?.()

    queue.push(wake)
    slotWaiters.set(key, queue)
  })
}

export function releaseSlot(key: string) {
  const next = slotWaiters.get(key)?.shift()
  if (next) {
    // Hand the slot to the next waiter rather than freeing and re-taking it.
    next()
    return
  }
  if (slotWaiters.get(key)?.length === 0) slotWaiters.delete(key)

  const used = slots.get(key) ?? 0
  if (used <= 1) slots.delete(key)
  else slots.set(key, used - 1)
}

export function openStreams(): number {
  let total = 0
  for (const count of slots.values()) total += count
  return total
}

/* ── circuit breaker ───────────────────────────────────────────────── */

/**
 * When a site starts refusing, asking harder makes it worse.
 *
 * A booru that is rate limiting answers 429 or 503 quickly, which means the
 * token bucket happily keeps feeding it requests — fast failures do not slow
 * anything down. Left alone, a throttle escalates into a ban, and every visitor
 * waits on a request that was never going to succeed.
 *
 * So after `THRESHOLD` consecutive failures the circuit opens and further calls
 * fail instantly from cache instead. After `COOLDOWN` it half-opens: exactly one
 * request is allowed through as a probe. That probe succeeding closes the
 * circuit; failing re-opens it with a longer cooldown, up to a ceiling.
 */
interface Breaker {
  failures: number
  openedAt: number
  cooldown: number
  probing: boolean
}

const breakers = (store.__all34Breakers ??= new Map<string, Breaker>())

const THRESHOLD = Number(process.env.BOORU_BREAKER_THRESHOLD ?? 5)
const BASE_COOLDOWN = 15_000
const MAX_COOLDOWN = 5 * 60_000

export class CircuitOpenError extends Error {
  readonly status = 503
  constructor(booru: string, seconds: number) {
    super(`${booru} is not responding. Pausing requests to it for ${seconds}s.`)
    this.name = 'CircuitOpenError'
  }
}

/** Throws when the circuit is open. Call before every upstream request. */
export function guard(booru: BooruId) {
  const breaker = breakers.get(booru)
  if (!breaker || breaker.failures < THRESHOLD) return

  const waited = Date.now() - breaker.openedAt
  if (waited < breaker.cooldown) {
    throw new CircuitOpenError(booru, Math.ceil((breaker.cooldown - waited) / 1000))
  }

  // Cooldown elapsed: let exactly one request through to test the water.
  if (breaker.probing) {
    throw new CircuitOpenError(booru, Math.ceil(breaker.cooldown / 1000))
  }
  breaker.probing = true
}

export function recordSuccess(booru: BooruId) {
  if (breakers.has(booru)) breakers.delete(booru)
}

export function recordFailure(booru: BooruId) {
  const breaker = breakers.get(booru) ?? { failures: 0, openedAt: 0, cooldown: BASE_COOLDOWN, probing: false }
  breaker.failures++
  breaker.probing = false

  if (breaker.failures >= THRESHOLD) {
    // Each failed probe doubles the wait, so a site that is down for an hour is
    // asked twelve times rather than two hundred.
    breaker.cooldown = breaker.openedAt === 0 ? BASE_COOLDOWN : Math.min(breaker.cooldown * 2, MAX_COOLDOWN)
    breaker.openedAt = Date.now()
  }

  breakers.set(booru, breaker)
}

/** Which sites are currently cut off, and for how much longer. */
export function openCircuits(): Record<string, number> {
  const out: Record<string, number> = {}
  const now = Date.now()
  for (const [id, breaker] of breakers) {
    if (breaker.failures < THRESHOLD) continue
    const left = Math.ceil((breaker.openedAt + breaker.cooldown - now) / 1000)
    if (left > 0) out[id] = left
  }
  return out
}

/**
 * A shared answer cache for upstream booru responses.
 *
 * The point is not speed — it is staying under the sites' rate limits. A listing
 * for a given (site, tags, page) is the same for everyone who asks, so the cache
 * is keyed on the *query*, not the visitor. At scale this is the difference
 * between one upstream request per visitor and one per minute per distinct
 * query.
 *
 * Three behaviours matter here:
 *
 *   single-flight   50 visitors asking for the same uncached page produce ONE
 *                   upstream request; the rest await the same promise. Without
 *                   this, a popular tag going cold is a thundering herd.
 *   stale-while-    an expired entry is still served immediately while a refresh
 *   revalidate      runs behind it, so upstream load stays flat instead of
 *                   spiking every time a TTL rolls over.
 *   negative cache  failures are remembered briefly, so a site that is down or
 *                   rate limiting is not hammered by every retry.
 *
 * Storage is in-process: right for one VPS, and it survives restarts through a
 * disk snapshot (a cold cache after every deploy is exactly when a ban is
 * earned). For several instances, swap the Store implementation for Redis —
 * everything above is written against that one interface.
 */

import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'

interface Entry {
  value: unknown
  /** ms epoch — served without contacting upstream until here. */
  fresh: number
  /** ms epoch — unusable after here, even as a stale answer. */
  dead: number
  /** A remembered failure: served as stale, never as fresh. */
  failed?: boolean
}

export interface CacheStats {
  hits: number
  stale: number
  misses: number
  coalesced: number
  upstream: number
  errors: number
  entries: number
}

export interface SwrOptions {
  /** Seconds the answer is served untouched. */
  ttl: number
  /** Extra seconds it may be served while a refresh runs behind it. */
  staleFor?: number
  /** Seconds to remember a failure. Short: it is a circuit breaker, not a cache. */
  negativeTtl?: number
}

const MAX_ENTRIES = Number(process.env.BOORU_CACHE_MAX ?? 5000)
const SNAPSHOT_PATH = process.env.BOORU_CACHE_FILE ?? join(process.cwd(), '.cache', 'answers.json')
const SNAPSHOT_EVERY_MS = 60_000

class AnswerCache {
  private map = new Map<string, Entry>()
  private inflight = new Map<string, Promise<unknown>>()
  private dirty = false

  stats: CacheStats = { hits: 0, stale: 0, misses: 0, coalesced: 0, upstream: 0, errors: 0, entries: 0 }

  /**
   * Read through the cache. `loader` runs at most once per key at a time; its
   * rejection is remembered for `negativeTtl` rather than propagating to every
   * waiting caller when a stale copy exists.
   */
  async swr<T>(key: string, opts: SwrOptions, loader: () => Promise<T>): Promise<{ value: T; state: 'hit' | 'stale' | 'miss' }> {
    const now = Date.now()
    const entry = this.map.get(key)

    if (entry && now < entry.fresh && !entry.failed) {
      this.stats.hits++
      this.touch(key, entry)
      return { value: entry.value as T, state: 'hit' }
    }

    if (entry && now < entry.dead) {
      this.stats.stale++
      // Refresh behind the answer we are about to return. Failures are absorbed:
      // the visitor already has something to look at.
      if (!this.inflight.has(key)) void this.load(key, opts, loader).catch(() => {})
      return { value: entry.value as T, state: 'stale' }
    }

    const pending = this.inflight.get(key)
    if (pending) {
      this.stats.coalesced++
      return { value: (await pending) as T, state: 'miss' }
    }

    this.stats.misses++
    return { value: await this.load(key, opts, loader), state: 'miss' }
  }

  private load<T>(key: string, opts: SwrOptions, loader: () => Promise<T>): Promise<T> {
    const run = (async () => {
      this.stats.upstream++
      try {
        const value = await loader()
        this.set(key, value, opts.ttl, opts.staleFor ?? 0)
        return value
      } catch (error) {
        this.stats.errors++
        const negative = opts.negativeTtl ?? 10
        const previous = this.map.get(key)
        // Remember the failure so a broken upstream is asked once per window,
        // but never let it overwrite a good answer we could still serve.
        if (!previous || previous.failed) {
          this.map.set(key, { value: undefined, fresh: 0, dead: Date.now() + negative * 1000, failed: true })
        }
        throw error
      } finally {
        this.inflight.delete(key)
      }
    })()

    this.inflight.set(key, run)
    return run
  }

  set(key: string, value: unknown, ttl: number, staleFor = 0) {
    const now = Date.now()
    this.map.delete(key)
    this.map.set(key, { value, fresh: now + ttl * 1000, dead: now + (ttl + staleFor) * 1000 })
    this.dirty = true
    this.evict()
  }

  /** Re-insert so Map iteration order stays least-recently-used first. */
  private touch(key: string, entry: Entry) {
    this.map.delete(key)
    this.map.set(key, entry)
  }

  private evict() {
    if (this.map.size <= MAX_ENTRIES) return
    const now = Date.now()
    for (const [key, entry] of this.map) {
      if (entry.dead < now) this.map.delete(key)
    }
    // Still over: drop the oldest until it fits.
    while (this.map.size > MAX_ENTRIES) {
      const oldest = this.map.keys().next()
      if (oldest.done) break
      this.map.delete(oldest.value)
    }
  }

  snapshot(): CacheStats {
    return { ...this.stats, entries: this.map.size }
  }

  /* ── disk persistence ─────────────────────────────────────────────────── */

  async save() {
    if (!this.dirty) return
    const now = Date.now()
    const live = [...this.map].filter(([, e]) => !e.failed && e.dead > now).slice(-MAX_ENTRIES)
    try {
      await mkdir(dirname(SNAPSHOT_PATH), { recursive: true })
      const tmp = `${SNAPSHOT_PATH}.tmp`
      await writeFile(tmp, JSON.stringify(live), 'utf8')
      // Rename, so a crash mid-write cannot leave a truncated file behind.
      await rename(tmp, SNAPSHOT_PATH)
      this.dirty = false
    } catch {
      // A cache that cannot persist is still a working cache.
    }
  }

  async restore() {
    try {
      const raw = await readFile(SNAPSHOT_PATH, 'utf8')
      const now = Date.now()
      for (const [key, entry] of JSON.parse(raw) as [string, Entry][]) {
        if (entry.dead > now) this.map.set(key, entry)
      }
    } catch {
      // No snapshot yet, or it is unreadable: start cold.
    }
  }
}

/**
 * One instance per process, parked on globalThis so Next's dev-mode module
 * reloads do not quietly start a second empty cache next to the warm one.
 */
const store = globalThis as typeof globalThis & { __all34Cache?: AnswerCache }

export const cache: AnswerCache = (store.__all34Cache ??= (() => {
  const created = new AnswerCache()
  void created.restore()

  const timer = setInterval(() => void created.save(), SNAPSHOT_EVERY_MS)
  // Do not hold the process open for the sake of a cache flush.
  timer.unref?.()
  for (const signal of ['SIGTERM', 'SIGINT'] as const) {
    process.once(signal, () => void created.save())
  }

  return created
})())

/** A stable cache key: sorted params, so tag order never splits the cache. */
export function cacheKey(scope: string, parts: Record<string, string | number | undefined>): string {
  const flat = Object.entries(parts)
    .filter(([, v]) => v !== undefined && v !== '')
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([k, v]) => `${k}=${v}`)
    .join('&')
  return `${scope}:${flat}`
}

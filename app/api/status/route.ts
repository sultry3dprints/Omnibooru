import { NextResponse } from 'next/server'
import { credentialStatus } from '@/lib/booru-server'
import { cache } from '@/lib/cache'
import { outboundQueues } from '@/lib/rate-limit'

export const runtime = 'nodejs'

/**
 * GET /api/status — reports which boorus have server-side credentials, so the
 * Settings panel can tell the user what is missing. Never returns key values.
 *
 * It also carries the cache and throttle counters. Watch `hitRate` after a
 * deployment: that number is what keeps upstream request volume flat as traffic
 * grows, and a sudden drop is the first sign of trouble.
 */
export async function GET() {
  const stats = cache.snapshot()
  const served = stats.hits + stats.stale + stats.misses + stats.coalesced

  return NextResponse.json(
    {
      credentials: credentialStatus(),
      proxyConfigured: Boolean(process.env.BOORU_PROXY_URL?.trim()),
      preferClientKeys: process.env.BOORU_PREFER_CLIENT_KEYS === '1',
      cache: {
        ...stats,
        served,
        // Anything the visitor got without waiting on the booru.
        hitRate: served > 0 ? Number((((stats.hits + stats.stale) / served) * 100).toFixed(1)) : 0,
      },
      upstreamQueues: outboundQueues(),
    },
    { headers: { 'Cache-Control': 'no-store' } },
  )
}

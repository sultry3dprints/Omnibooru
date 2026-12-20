import { NextResponse } from 'next/server'
import { credentialStatus } from '@/lib/booru-server'
import { cache } from '@/lib/cache'
import { openCircuits, openStreams, outboundQueues } from '@/lib/rate-limit'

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
      // Sites currently cut off, with seconds until the next probe. Anything
      // listed here is failing; anything persistently listed needs looking at.
      openCircuits: openCircuits(),
      // Proxied media streams in flight. Climbing toward BOORU_TOTAL_STREAMS
      // means the box is saturated, not that the sites are slow.
      openStreams: openStreams(),
    },
    { headers: { 'Cache-Control': 'no-store' } },
  )
}

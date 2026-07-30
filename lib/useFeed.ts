'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { BooruId } from './boorus'
import { encodeAuth, type Credentials } from './settings'
import type { BooruPost, MixMode, PostsResponse } from './types'

export type { MixMode }

/** One site plus the tags to search it with. */
export interface FeedSource {
  booru: BooruId
  tags: string
}

export interface SourceState {
  posts: BooruPost[]
  page: number
  count: number | null
  hasMore: boolean
  loading: boolean
  error: string | null
  started: boolean
}

export interface FeedGroup {
  source: FeedSource
  state: SourceState
}

interface Options {
  sources: FeedSource[]
  mixMode: MixMode
  proxyUrl: string
  limit: number
  credentials: Partial<Record<BooruId, Credentials>>
  enabled: boolean
}

interface Result {
  groups: FeedGroup[]
  /** All loaded posts in display order for the current mix mode. */
  posts: BooruPost[]
  isLoading: boolean
  hasMore: boolean
  errors: { source: FeedSource; message: string }[]
  loadMore: () => void
  retry: () => void
}

const EMPTY: SourceState = {
  posts: [],
  page: 0,
  count: null,
  hasMore: true,
  loading: false,
  error: null,
  started: false,
}

const keyOf = (source: FeedSource) => `${source.booru}\u0000${source.tags}`

/**
 * Multi-site paged feed. Every source keeps its own cursor, so one site running
 * dry or erroring never stalls the others. In `grouped` mode only one source is
 * in flight at a time; in `mixed` mode all of them advance together.
 */
export function useFeed({ sources, mixMode, proxyUrl, limit, credentials, enabled }: Options): Result {
  const [states, setStates] = useState<Record<string, SourceState>>({})

  // Mirror for the scroll callback, which must read the latest cursors without
  // being re-created on every state change.
  const ref = useRef<Record<string, SourceState>>({})
  const epoch = useRef(0)

  const auths = useMemo(
    () => Object.fromEntries(sources.map((s) => [s.booru, encodeAuth(credentials[s.booru])])),
    [sources, credentials],
  )

  // Any change here means a different feed: reset and start over.
  const signature = useMemo(
    () =>
      JSON.stringify({
        sources: sources.map((s) => [s.booru, s.tags]),
        mixMode,
        proxyUrl,
        limit,
        auths,
      }),
    [sources, mixMode, proxyUrl, limit, auths],
  )

  const patch = useCallback((key: string, fn: (state: SourceState) => SourceState) => {
    setStates((prev) => {
      const next = { ...prev, [key]: fn(prev[key] ?? EMPTY) }
      ref.current = next
      return next
    })
  }, [])

  const load = useCallback(
    async (source: FeedSource, page: number) => {
      const key = keyOf(source)
      const mine = epoch.current

      patch(key, (s) => ({ ...s, loading: true, started: true, error: null }))

      try {
        const params = new URLSearchParams({
          booru: source.booru,
          tags: source.tags,
          page: String(page),
          limit: String(limit),
        })
        if (proxyUrl.trim()) params.set('proxy', proxyUrl.trim())

        const auth = auths[source.booru]
        const res = await fetch(`/api/booru?${params.toString()}`, {
          headers: auth ? { 'x-booru-auth': auth } : undefined,
        })
        const body: unknown = await res.json().catch(() => null)
        if (mine !== epoch.current) return

        if (!res.ok) {
          throw new Error((body as { error?: string } | null)?.error ?? `Request failed (${res.status})`)
        }

        const data = body as PostsResponse
        patch(key, (s) => ({
          ...s,
          posts: page === 0 ? data.posts : dedupe([...s.posts, ...data.posts]),
          page,
          count: data.count,
          hasMore: data.hasMore,
          loading: false,
        }))
      } catch (err) {
        if (mine !== epoch.current) return
        patch(key, (s) => ({
          ...s,
          loading: false,
          hasMore: false,
          error: err instanceof Error ? err.message : 'Unexpected error',
        }))
      }
    },
    [auths, limit, proxyUrl, patch],
  )

  useEffect(() => {
    epoch.current += 1
    ref.current = {}
    setStates({})
    if (!enabled || sources.length === 0) return

    // Grouped mode shows one site at a time, so only the first one starts here.
    const initial = mixMode === 'grouped' ? sources.slice(0, 1) : sources
    for (const source of initial) void load(source, 0)
    // `signature` covers sources/mixMode/limit/proxy/auth; load is derived from them.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signature, enabled])

  const loadMore = useCallback(() => {
    if (!enabled) return
    const current = ref.current

    if (mixMode === 'grouped') {
      // Walk the sites in order; act on the first one with anything left.
      for (const source of sources) {
        const state = current[keyOf(source)] ?? EMPTY
        if (state.loading) return
        if (!state.started) return void load(source, 0)
        if (state.hasMore) return void load(source, state.page + 1)
      }
      return
    }

    for (const source of sources) {
      const state = current[keyOf(source)] ?? EMPTY
      if (state.loading) continue
      if (!state.started) void load(source, 0)
      else if (state.hasMore) void load(source, state.page + 1)
    }
  }, [enabled, mixMode, sources, load])

  const retry = useCallback(() => {
    for (const source of sources) {
      const state = ref.current[keyOf(source)] ?? EMPTY
      if (state.error) void load(source, state.page)
    }
  }, [sources, load])

  const groups = useMemo<FeedGroup[]>(
    () => sources.map((source) => ({ source, state: states[keyOf(source)] ?? EMPTY })),
    [sources, states],
  )

  const posts = useMemo(
    () => (mixMode === 'grouped' ? groups.flatMap((g) => g.state.posts) : interleave(groups.map((g) => g.state.posts))),
    [groups, mixMode],
  )

  const isLoading = groups.some((g) => g.state.loading)
  const hasMore = groups.some((g) => !g.state.started || g.state.hasMore)
  const errors = groups
    .filter((g) => g.state.error)
    .map((g) => ({ source: g.source, message: g.state.error as string }))

  return { groups, posts, isLoading, hasMore, errors, loadMore, retry }
}

/** Round-robin merge, so every site is represented near the top of the feed. */
function interleave(lists: BooruPost[][]): BooruPost[] {
  const out: BooruPost[] = []
  const longest = Math.max(0, ...lists.map((l) => l.length))
  for (let i = 0; i < longest; i += 1) {
    for (const list of lists) {
      if (i < list.length) out.push(list[i])
    }
  }
  return out
}

function dedupe(list: BooruPost[]): BooruPost[] {
  const seen = new Set<string>()
  return list.filter((post) => {
    const key = `${post.booru}:${post.id}`
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}

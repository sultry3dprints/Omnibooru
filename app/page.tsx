'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ArrowClockwise, ArrowSquareOut } from '@phosphor-icons/react/dist/ssr'
import AgeGate from '@/components/AgeGate'
import Header from '@/components/Header'
import MasonryGrid from '@/components/MasonryGrid'
import MobileFilters from '@/components/MobileFilters'
import PostViewer from '@/components/PostViewer'
import SearchBar from '@/components/SearchBar'
import SettingsDialog from '@/components/SettingsDialog'
import SourceBar from '@/components/SourceBar'
import MediaRetryBar from '@/components/MediaRetryBar'
import SiteFooter from '@/components/SiteFooter'
import { BOORUS, buildTagQuery, parseTags, type BooruId, type SortKey } from '@/lib/boorus'
import { dedupe } from '@/lib/dedupe'
import { useSettings } from '@/lib/settings'
import { useFeed, type FeedSource } from '@/lib/useFeed'
import type { BooruPost } from '@/lib/types'

export default function HomePage() {
  const { settings, update, loaded } = useSettings()

  // Drafts are what the inputs hold; the committed values drive the feed, so a
  // half-typed tag never triggers a request.
  const [draft, setDraft] = useState('')
  const [query, setQuery] = useState('')
  const [siteDrafts, setSiteDrafts] = useState<Partial<Record<BooruId, string>>>({})

  const [sort, setSort] = useState<SortKey>('newest')
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [openIndex, setOpenIndex] = useState<number | null>(null)

  const sources = settings.sources.length > 0 ? settings.sources : [settings.booru]
  const perSite = settings.perSiteTagsEnabled && sources.length > 1
  const primary = sources[0]

  // Committed per-site queries live in settings; the drafts always start empty,
  // because the input is an adder rather than a mirror of the query.
  useEffect(() => {
    if (loaded) setSiteDrafts({})
  }, [loaded])

  const feedSources = useMemo<FeedSource[]>(
    () =>
      sources.map((id) => {
        const raw = perSite ? (settings.perSiteTags[id] ?? query) : query
        return { booru: id, tags: buildTagQuery(raw, sort, BOORUS[id].flavor) }
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [sources.join(','), perSite, query, sort, settings.perSiteTags],
  )

  const feed = useFeed({
    sources: feedSources,
    mixMode: settings.mixMode,
    proxyUrl: settings.proxyUrl,
    limit: settings.perPage,
    credentials: settings.credentials,
    enabled: loaded && settings.ageConfirmed,
  })

  // The boorus have no reliable file-type metatag, so kinds are filtered here.
  // A page filtered down to nothing simply leaves the sentinel in view, which
  // pulls the next page — the feed keeps filling itself.
  const kinds = settings.mediaKinds
  const filter = useCallback(
    (list: BooruPost[]) => (kinds.length === 3 ? list : list.filter((post) => kinds.includes(post.kind))),
    [kinds],
  )

  /**
   * In grouped mode the feed is rendered one site-section at a time, so each
   * section needs the offset of its first post in the flat list the viewer
   * navigates.
   */
  const sections = useMemo(() => {
    if (settings.mixMode !== 'grouped' || sources.length < 2) return null
    let offset = 0
    return feed.groups.map((group) => {
      const posts = filter(group.state.posts)
      const section = { ...group, posts, offset }
      offset += posts.length
      return section
    })
  }, [feed.groups, filter, settings.mixMode, sources.length])

  const flat = useMemo(() => {
    // Grouped mode is "show me each site's own view", so collapsing across the
    // section boundary would erase the thing the mode exists for.
    if (sections) return sections.flatMap((s) => s.posts)
    const list = filter(feed.posts)
    return settings.dedupe ? dedupe(list) : list
  }, [sections, filter, feed.posts, settings.dedupe])

  const sentinel = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    const node = sentinel.current
    if (!node || !feed.hasMore) return

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) feed.loadMore()
      },
      { rootMargin: '800px 0px' },
    )
    observer.observe(node)
    return () => observer.disconnect()
  }, [feed.loadMore, feed.hasMore, feed.posts.length, flat.length])

  const commit = useCallback((next: string) => {
    setQuery(next)
    setOpenIndex(null)
  }, [])

  const commitSite = useCallback(
    (booru: BooruId, next: string) => {
      update({ perSiteTags: { ...settings.perSiteTags, [booru]: next } })
      setOpenIndex(null)
    },
    [settings.perSiteTags, update],
  )

  /**
   * Add tags to a query, dropping any earlier copy of the same tag (in either
   * sign) so "+cat" then "-cat" flips rather than contradicting itself.
   */
  const merge = useCallback((current: string, incoming: string[]) => {
    const out = parseTags(current)
    for (const tag of incoming) {
      const bare = tag.replace(/^-/, '')
      const opposite = tag.startsWith('-') ? bare : `-${bare}`
      const at = out.findIndex((t) => t === tag || t === opposite)
      if (at >= 0) out.splice(at, 1)
      out.push(tag)
    }
    return out.join(' ')
  }, [])

  /** Commit typed or accepted tags, then empty the box they came from. */
  const addShared = useCallback(
    (incoming: string[]) => {
      if (incoming.length === 0) return
      setQuery((prev) => merge(prev, incoming))
      setDraft('')
      setOpenIndex(null)
    },
    [merge],
  )

  const addSite = useCallback(
    (booru: BooruId, incoming: string[]) => {
      if (incoming.length === 0) return
      update({
        perSiteTags: { ...settings.perSiteTags, [booru]: merge(settings.perSiteTags[booru] ?? '', incoming) },
      })
      setSiteDrafts((prev) => ({ ...prev, [booru]: '' }))
      setOpenIndex(null)
    },
    [merge, settings.perSiteTags, update],
  )

  /** The button commits whatever is typed — in per-site mode, every box at once. */
  const commitAll = useCallback(() => {
    if (!perSite) {
      addShared(parseTags(draft))
      return
    }

    const merged = { ...settings.perSiteTags }
    let changed = false
    for (const id of sources) {
      const incoming = parseTags(siteDrafts[id] ?? '')
      if (incoming.length === 0) continue
      merged[id] = merge(merged[id] ?? '', incoming)
      changed = true
    }
    if (!changed) return

    update({ perSiteTags: merged })
    setSiteDrafts(Object.fromEntries(sources.map((id) => [id, ''])))
    setOpenIndex(null)
  }, [perSite, addShared, draft, settings.perSiteTags, sources, siteDrafts, merge, update])

  /** Turning per-site mode on seeds every empty box from the shared query. */
  const setPerSite = useCallback(
    (value: boolean) => {
      if (value) {
        const merged = { ...settings.perSiteTags }
        for (const id of sources) if (!merged[id]) merged[id] = query
        update({ perSiteTagsEnabled: true, perSiteTags: merged })
      } else {
        update({ perSiteTagsEnabled: false })
      }
    },
    [settings.perSiteTags, sources, query, update],
  )

  /** Clicking a tag in the viewer adds it as required (+) or excluded (−). */
  const addTag = useCallback(
    (tag: string, exclude: boolean) => {
      const token = exclude ? `-${tag}` : tag
      if (perSite) {
        const post = flat[openIndex ?? 0]
        addSite(post ? post.booru : primary, [token])
      } else {
        addShared([token])
      }
    },
    [perSite, flat, openIndex, primary, addSite, addShared],
  )


  if (!loaded) return null
  if (!settings.ageConfirmed) return <AgeGate onConfirm={() => update({ ageConfirmed: true })} />

  const loadedCount = feed.posts.length
  const totalMatches = feed.groups.reduce<number | null>(
    (sum, group) => (sum === null || group.state.count === null ? null : sum + group.state.count),
    0,
  )

  const status =
    feed.errors.length === sources.length && sources.length > 0
      ? 'Request failed'
      : flat.length !== loadedCount
        ? `${flat.length} of ${loadedCount} shown`
        : totalMatches !== null && totalMatches > 0
          ? `${totalMatches.toLocaleString('en-US')} matches`
          : loadedCount > 0
            ? `${loadedCount} loaded`
            : feed.isLoading
              ? 'Loading…'
              : ''

  const open = openIndex !== null ? flat[openIndex] : undefined

  /**
   * Rendered at the bottom once there are posts, at the top when there are not:
   * a request that fails on page five should surface where the user is, with the
   * retry within reach, rather than above content they have scrolled past.
   */
  const errorNotice = (
    <div className="notice">
      {feed.errors.map(({ source, message }) => (
        <p className="notice-line" key={source.booru}>
          <span className="badge badge-site">{BOORUS[source.booru].label}</span>
          {message}
        </p>
      ))}
      <div className="dialog-actions">
        <button type="button" className="btn btn-secondary" onClick={() => setSettingsOpen(true)}>
          Settings
        </button>
        <button type="button" className="btn btn-primary" onClick={feed.retry}>
          <ArrowClockwise size={15} />
          Retry
        </button>
      </div>
    </div>
  )

  // Danbooru caps anonymous searches at two tags, which otherwise returns an
  // error the user cannot interpret.
  const danbooruLimited =
    sources.includes('danbooru') &&
    !(settings.credentials.danbooru?.apiKey && settings.credentials.danbooru?.userId) &&
    parseTags(perSite ? (settings.perSiteTags.danbooru ?? query) : query).length > 2

  return (
    <div className="shell">
      <Header
        sources={sources}
        onSourcesChange={(next) => update({ sources: next, booru: next[0] ?? settings.booru })}
        sort={sort}
        kinds={kinds}
        onSortChange={setSort}
        onKindsChange={(next) => update({ mediaKinds: next })}
        onToggleSettings={() => setSettingsOpen((open) => !open)}
        settingsOpen={settingsOpen}
        status={status}
      />

      <SearchBar
        draft={draft}
        query={query}
        sources={sources}
        siteDrafts={siteDrafts}
        siteQueries={settings.perSiteTags}
        perSite={perSite}
        credentials={settings.credentials}
        proxyUrl={settings.proxyUrl}
        onDraftChange={setDraft}
        onSiteDraftChange={(booru, value) => setSiteDrafts((prev) => ({ ...prev, [booru]: value }))}
        onSubmit={commitAll}
        onAdd={(tag) => addShared([tag])}
        onSiteAdd={(booru, tag) => addSite(booru, [tag])}
        onSiteSubmit={(booru) => addSite(booru, parseTags(siteDrafts[booru] ?? ''))}
        onCommit={commit}
        onSiteCommit={commitSite}
      />

      <MobileFilters
        sort={sort}
        kinds={settings.mediaKinds}
        status={status}
        onSortChange={setSort}
        onKindsChange={(next) => update({ mediaKinds: next })}
      />

      <SourceBar
        count={sources.length}
        perSite={settings.perSiteTagsEnabled}
        mixMode={settings.mixMode}
        onPerSiteChange={setPerSite}
        onMixModeChange={(mode) => update({ mixMode: mode })}
      />

      <main className="feed">
        {danbooruLimited && (
          <p className="empty text-muted">
            Danbooru allows two tags per search without an API key — add yours in Settings.
          </p>
        )}

        {feed.errors.length > 0 && flat.length === 0 && errorNotice}

        {flat.length === 0 && !feed.isLoading && feed.errors.length === 0 && (
          <p className="empty text-muted">
            {loadedCount > 0
              ? 'No posts of the selected file types on this page — scroll to keep loading.'
              : `No posts match ${query ? `“${query}”` : 'this query'}.`}
          </p>
        )}

        {sections ? (
          sections.map((section) => (
            <section className="site-section" key={section.source.booru}>
              <div className="site-head">
                <h2 className="site-title">{BOORUS[section.source.booru].label}</h2>
                <a
                  className="site-link text-muted"
                  href={`https://${BOORUS[section.source.booru].domain}`}
                  target="_blank"
                  rel="noreferrer noopener"
                >
                  {BOORUS[section.source.booru].domain}
                  <ArrowSquareOut size={11} />
                </a>

                <span className="site-tags">
                  {parseTags(section.source.tags).map((tag) => (
                    <span className={tag.startsWith('-') ? 'tchip tchip-neg' : 'tchip tchip-pos'} key={tag}>
                      <span className="tchip-sign tchip-sign-static">{tag.startsWith('-') ? '−' : '+'}</span>
                      <span className="tchip-name">{tag.replace(/^-/, '')}</span>
                    </span>
                  ))}
                </span>

                <span className="site-count text-muted">
                  {section.state.error
                    ? section.state.error
                    : section.state.count !== null
                      ? `${section.state.count.toLocaleString('en-US')} matches`
                      : `${section.posts.length} loaded`}
                </span>
              </div>

              <MasonryGrid
                posts={section.posts}
                columns={settings.columns}
                proxyMedia={settings.proxyMedia}
                quality={settings.gridQuality}
                ratio={settings.gridRatio}
                width={settings.feedWidth}
                fit={settings.gridFit}
                gap={settings.gridGap}
                showSource={false}
                onOpen={(index) => setOpenIndex(section.offset + index)}
              />
            </section>
          ))
        ) : (
          <MasonryGrid
            posts={flat}
            columns={settings.columns}
            proxyMedia={settings.proxyMedia}
            quality={settings.gridQuality}
            ratio={settings.gridRatio}
            width={settings.feedWidth}
            fit={settings.gridFit}
            gap={settings.gridGap}
            showSource={sources.length > 1}
            onOpen={(index) => setOpenIndex(index)}
          />
        )}

        <div ref={sentinel} className="sentinel">
          {/* A page that failed mid-scroll belongs where the user is looking, not
              at the top of a feed they have already scrolled past. */}
          {feed.errors.length > 0 && flat.length > 0 && errorNotice}
          {feed.isLoading && <span className="spinner" aria-label="Loading" />}
          {!feed.isLoading && feed.errors.length === 0 && !feed.hasMore && flat.length > 0 && (
            <span className="text-muted">End of results</span>
          )}
          {!feed.isLoading && feed.errors.length === 0 && feed.hasMore && flat.length > 0 && (
            <button type="button" className="btn btn-secondary" onClick={feed.loadMore}>
              Load more
            </button>
          )}
        </div>
      </main>

      <SiteFooter />

      <MediaRetryBar />

      {open && (
        <PostViewer
          post={open}
          proxyMedia={settings.proxyMedia}
          quality={settings.viewerQuality}
          hasPrev={openIndex! > 0}
          hasNext={openIndex! < flat.length - 1}
          onClose={() => setOpenIndex(null)}
          onPrev={() => setOpenIndex((i) => Math.max(0, (i ?? 0) - 1))}
          onNext={() => setOpenIndex((i) => Math.min(flat.length - 1, (i ?? 0) + 1))}
          onTagClick={addTag}
        />
      )}

      {settingsOpen && <SettingsDialog onClose={() => setSettingsOpen(false)} />}
    </div>
  )
}

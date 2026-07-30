'use client'

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import { BOORUS, DEFAULT_BOORU, isBooruId, type BooruId } from './boorus'
import type { BooruPost, MediaKind, MixMode } from './types'

/** A booru credential pair as the user typed it into Settings. */
export interface Credentials {
  /** api_key, or the API key half of a username + key pair. */
  apiKey: string
  /** user_id, or the username half. */
  userId: string
}

/**
 * Resolution ladder. The booru API only offers three real sizes, so the fourth
 * step is ours: /api/media routed through Next's image optimiser, which
 * re-encodes to WebP at the width the grid actually needs.
 *
 *   thumb      preview_url, ~150px  — least data, soft on wide cards
 *   optimised  server-resized WebP  — sized to the column, typically 20–60 kB
 *   sample     sample_url, ~850px   — the booru's own downscale
 *   original   file_url             — full resolution, can be several MB
 */
export const QUALITY_LEVELS = ['thumb', 'optimised', 'sample', 'original'] as const
export type QualityLevel = (typeof QUALITY_LEVELS)[number]

/** Card shapes. `masonry` is the odd one out: no fixed ratio at all. */
export const GRID_RATIOS = {
  masonry: { label: 'Masonry', hint: 'Every post keeps its own proportions', ratio: null },
  square: { label: 'Square', hint: '1:1 — even rows, tightest packing', ratio: '1 / 1' },
  classic: { label: 'Classic', hint: '3:4 — gentlest crop on most posts', ratio: '3 / 4' },
  portrait: { label: 'Portrait', hint: '4:5 — suits character art', ratio: '4 / 5' },
  tall: { label: 'Tall', hint: '2:3 — poster proportions', ratio: '2 / 3' },
  story: { label: 'Story', hint: '9:16 — phone-screen proportions', ratio: '9 / 16' },
  photo: { label: 'Photo', hint: '4:3 — classic camera frame', ratio: '4 / 3' },
  landscape: { label: 'Landscape', hint: '3:2 — suits scenery', ratio: '3 / 2' },
  wide: { label: 'Wide', hint: '16:9 — video proportions', ratio: '16 / 9' },
} as const

/**
 * How wide the feed itself is allowed to get.
 *
 * On a wide monitor a full-width feed makes every card enormous — worst at one
 * or two columns, where a single post fills the screen. Capping the column and
 * centring it is what makes the fixed shapes usable at all.
 */
export const FEED_WIDTHS = {
  narrow: { label: 'Narrow', hint: '760px — one post at a comfortable reading size', px: 760 },
  medium: { label: 'Medium', hint: '1100px — the default', px: 1100 },
  wide: { label: 'Wide', hint: '1600px', px: 1600 },
  full: { label: 'Full', hint: 'Edge to edge — best with many columns', px: null },
} as const

export type FeedWidth = keyof typeof FEED_WIDTHS

export type GridRatio = keyof typeof GRID_RATIOS

/**
 * A post's shape as height ÷ width, used for column balancing.
 *
 * Unclamped on purpose: the card draws at the post's true ratio, and if this
 * disagreed with what is drawn the shortest-column choice would be made against
 * a height that never appears — which is itself a source of a ragged grid.
 */
export function cardRatio(width: number, height: number): number {
  if (width <= 0 || height <= 0) return 1.35
  return height / width
}

export const GRID_GAPS: Record<Settings['gridGap'], string> = {
  tight: 'var(--space-1)',
  normal: 'var(--space-3)',
  roomy: 'var(--space-6)',
}

export interface Settings {
  booru: BooruId
  /** Sites searched at once. The first one is the autocomplete source. */
  sources: BooruId[]
  /** Use a separate tag query per site instead of the shared box. */
  perSiteTagsEnabled: boolean
  perSiteTags: Partial<Record<BooruId, string>>
  /** 'mixed' interleaves the sites; 'grouped' shows them one after another. */
  mixMode: MixMode
  /** Per-browser override of BOORU_PROXY_URL. Use {url} as the placeholder. */
  /** Collapse posts that share an MD5 across sites. See lib/dedupe.ts. */
  dedupe: boolean
  proxyUrl: string
  /**
   * Route images and video through /api/media instead of hotlinking.
   * On by default: Gelbooru and Rule34 CDNs reject requests whose Referer is
   * not their own site, so direct <img src> often returns 403.
   */
  proxyMedia: boolean
  columns: number
  /** 'auto' = optimised, sized to the current column width. */
  gridQuality: 'auto' | QualityLevel
  /** Card shape: masonry keeps every post's own ratio; the rest are uniform. */
  gridRatio: GridRatio
  /** Cap on the feed's own width, so cards are not monitor-wide. */
  feedWidth: FeedWidth
  /** How a post fills a fixed-ratio card. */
  gridFit: 'cover' | 'contain'
  /** Gap between cards, in the design system's spacing steps. */
  gridGap: 'tight' | 'normal' | 'roomy'
  viewerQuality: 'optimised' | 'sample' | 'original'
  /** Which file kinds to show. Empty is not allowed — at least one stays on. */
  mediaKinds: MediaKind[]
  /**
   * Credentials the user typed in, kept in this browser only and sent per
   * request in the x-booru-auth header. The server uses its own .env values
   * first and falls back to these.
   */
  credentials: Partial<Record<BooruId, Credentials>>
  perPage: number
  ageConfirmed: boolean
}

const STORAGE_KEY = 'booru-client:settings:v1'

export const DEFAULT_SETTINGS: Settings = {
  booru: DEFAULT_BOORU,
  sources: [DEFAULT_BOORU],
  perSiteTagsEnabled: false,
  perSiteTags: {},
  mixMode: 'mixed',
  dedupe: true,
  proxyUrl: '',
  // Off: media loads straight from each site's CDN. Gelbooru still goes through
  // /api/media, because its hosts enforce a Referer check.
  proxyMedia: false,
  columns: 1,
  // Sample rather than Optimised: no re-encoding on the server, so nothing but
  // HTML and JSON passes through the host.
  gridQuality: 'sample',
  gridRatio: 'masonry',
  feedWidth: 'medium',
  gridFit: 'cover',
  gridGap: 'normal',
  viewerQuality: 'sample',
  mediaKinds: ['image', 'gif', 'video'],
  credentials: {},
  perPage: 40,
  ageConfirmed: false,
}

interface SettingsContextValue {
  settings: Settings
  update: (patch: Partial<Settings>) => void
  /** False until localStorage has been read — render nothing before that. */
  loaded: boolean
}

const SettingsContext = createContext<SettingsContextValue | null>(null)

function sanitise(raw: unknown): Partial<Settings> {
  if (!raw || typeof raw !== 'object') return {}
  const v = raw as Record<string, unknown>

  // Older builds stored gridQuality 'preview' and a viewerOriginal boolean.
  const grid = v.gridQuality === 'preview' ? 'thumb' : v.gridQuality
  const viewer =
    v.viewerQuality ?? (typeof v.viewerOriginal === 'boolean' ? (v.viewerOriginal ? 'original' : 'sample') : undefined)

  return {
    booru: isBooruId(v.booru) ? v.booru : undefined,
    sources: isSourceList(v.sources) ? v.sources : undefined,
    perSiteTagsEnabled: typeof v.perSiteTagsEnabled === 'boolean' ? v.perSiteTagsEnabled : undefined,
    perSiteTags: sanitiseTagMap(v.perSiteTags),
    mixMode: v.mixMode === 'mixed' || v.mixMode === 'grouped' ? v.mixMode : undefined,
    proxyUrl: typeof v.proxyUrl === 'string' ? v.proxyUrl : undefined,
    proxyMedia: typeof v.proxyMedia === 'boolean' ? v.proxyMedia : undefined,
    columns: typeof v.columns === 'number' ? Math.min(Math.max(v.columns, 1), 8) : undefined,
    gridQuality: grid === 'auto' || isQuality(grid) ? (grid as Settings['gridQuality']) : undefined,
    gridRatio: typeof v.gridRatio === 'string' && v.gridRatio in GRID_RATIOS ? (v.gridRatio as GridRatio) : undefined,
    feedWidth: typeof v.feedWidth === 'string' && v.feedWidth in FEED_WIDTHS ? (v.feedWidth as FeedWidth) : undefined,
    gridFit: v.gridFit === 'cover' || v.gridFit === 'contain' ? v.gridFit : undefined,
    gridGap:
      v.gridGap === 'tight' || v.gridGap === 'normal' || v.gridGap === 'roomy' ? v.gridGap : undefined,
    viewerQuality:
      viewer === 'optimised' || viewer === 'sample' || viewer === 'original' ? viewer : undefined,
    mediaKinds: isKindList(v.mediaKinds) ? v.mediaKinds : undefined,
    credentials: sanitiseCredentials(v.credentials),
    perPage: typeof v.perPage === 'number' ? Math.min(Math.max(v.perPage, 10), 100) : undefined,
    ageConfirmed: typeof v.ageConfirmed === 'boolean' ? v.ageConfirmed : undefined,
  }
}

export function SettingsProvider({ children }: { children: React.ReactNode }) {
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS)
  const [loaded, setLoaded] = useState(false)

  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY)
      if (raw) {
        const patch = sanitise(JSON.parse(raw))
        setSettings((prev) => ({ ...prev, ...stripUndefined(patch) }))
      }
    } catch {
      // Corrupt or unavailable storage: fall back to defaults.
    }
    setLoaded(true)
  }, [])

  useEffect(() => {
    if (!loaded) return
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(settings))
    } catch {
      // Private mode / quota: settings stay in memory for this session.
    }
  }, [settings, loaded])

  const update = useCallback((patch: Partial<Settings>) => {
    setSettings((prev) => ({ ...prev, ...patch }))
  }, [])

  const value = useMemo(() => ({ settings, update, loaded }), [settings, update, loaded])

  return <SettingsContext.Provider value={value}>{children}</SettingsContext.Provider>
}

export function useSettings(): SettingsContextValue {
  const ctx = useContext(SettingsContext)
  if (!ctx) throw new Error('useSettings must be used inside <SettingsProvider>')
  return ctx
}

/* ── credentials ─────────────────────────────────────────────────────────── */

function sanitiseCredentials(raw: unknown): Partial<Record<BooruId, Credentials>> | undefined {
  if (!raw || typeof raw !== 'object') return undefined
  const out: Partial<Record<BooruId, Credentials>> = {}
  for (const [id, value] of Object.entries(raw as Record<string, unknown>)) {
    if (!isBooruId(id) || !value || typeof value !== 'object') continue
    const v = value as Record<string, unknown>
    const apiKey = typeof v.apiKey === 'string' ? v.apiKey.trim() : ''
    const userId = typeof v.userId === 'string' ? v.userId.trim() : ''
    if (apiKey || userId) out[id] = { apiKey, userId }
  }
  return out
}

/** base64url JSON for the x-booru-auth request header. */
export function encodeAuth(credentials?: Credentials): string {
  if (!credentials?.apiKey && !credentials?.userId) return ''
  const json = JSON.stringify({ apiKey: credentials.apiKey || undefined, userId: credentials.userId || undefined })
  const b64 = typeof window === 'undefined' ? Buffer.from(json).toString('base64') : window.btoa(json)
  return b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

/* ── URL building ────────────────────────────────────────────────────────── */

/** base64url — keeps the media route free of a query string. */
export function encodeMedia(url: string): string {
  const b64 = typeof window === 'undefined' ? Buffer.from(url).toString('base64') : window.btoa(url)
  return b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

/**
 * Resolve a media URL. `forceProxy` is the user's “always route through this
 * server” setting; pass the post's site so CDNs that serve cross-origin are
 * loaded direct, which is both faster for the user and free for the host.
 */
export function mediaSrc(url: string, forceProxy: boolean, booru?: BooruId): string {
  if (!url) return url
  return needsProxy(forceProxy, booru) ? `/api/media/${encodeMedia(url)}` : url
}

/** Gelbooru checks Referer, so its files must come through /api/media. */
export function needsProxy(forceProxy: boolean, booru?: BooruId): boolean {
  if (forceProxy) return true
  return booru ? !BOORUS[booru].hotlink : true
}

// Widths next/image is allowed to emit (deviceSizes ∪ imageSizes in next.config).
const NEXT_WIDTHS = [256, 384, 640, 750, 828, 1080, 1200, 1920]

/**
 * Server-resized WebP at the smallest allowed width that covers `targetWidth`.
 * Hotlink-friendly sites are handed to the optimiser as remote URLs (see
 * images.remotePatterns); Gelbooru goes via /api/media, because the optimiser
 * cannot send the Referer its CDN demands.
 */
export function optimisedSrc(url: string, targetWidth: number, quality = 70, booru?: BooruId): string {
  const width = NEXT_WIDTHS.find((w) => w >= targetWidth) ?? NEXT_WIDTHS[NEXT_WIDTHS.length - 1]
  const source = needsProxy(false, booru) ? `/api/media/${encodeMedia(url)}` : url
  return `/_next/image?url=${encodeURIComponent(source)}&w=${width}&q=${quality}`
}

function fileForLevel(post: BooruPost, level: QualityLevel): string {
  if (level === 'thumb') return post.previewUrl || post.sampleUrl || post.fileUrl
  if (level === 'sample') return post.sampleUrl || post.fileUrl || post.previewUrl
  return post.fileUrl || post.sampleUrl || post.previewUrl
}

/** Optimising only makes sense for still images. */
export function canOptimise(post: BooruPost): boolean {
  return post.kind === 'image'
}

/**
 * The grid's source for one card. `columnWidth` is the measured CSS width of a
 * column, so 8 narrow columns fetch 256px files and one wide column fetches
 * 1200px — the data saved scales with the layout.
 */
export function gridSrc(
  post: BooruPost,
  quality: Settings['gridQuality'],
  columnWidth: number,
  proxyMedia: boolean,
): string {
  const level: QualityLevel = quality === 'auto' ? 'optimised' : quality

  if (level === 'optimised') {
    if (canOptimise(post)) {
      // Feed the optimiser the sample when it is big enough for this column;
      // only reach for the original on very wide layouts.
      const source = columnWidth > 800 ? fileForLevel(post, 'original') : fileForLevel(post, 'sample')
      return optimisedSrc(source, Math.max(256, Math.round(columnWidth)), 70, proxyMedia ? undefined : post.booru)
    }
    // GIF and video cannot be re-encoded here: a GIF's sample is a still frame,
    // so the original is the only animating source.
    return mediaSrc(
      post.kind === 'gif' ? fileForLevel(post, 'original') : fileForLevel(post, 'thumb'),
      proxyMedia,
      post.booru,
    )
  }

  return mediaSrc(fileForLevel(post, level), proxyMedia, post.booru)
}

/** The viewer's source, at the chosen level. */
export function viewerSrc(
  post: BooruPost,
  quality: Settings['viewerQuality'],
  stageWidth: number,
  proxyMedia: boolean,
): string {
  if (post.kind === 'video') return mediaSrc(post.fileUrl, proxyMedia, post.booru)

  if (quality === 'optimised' && canOptimise(post)) {
    return optimisedSrc(
      fileForLevel(post, 'original'),
      Math.max(640, Math.round(stageWidth)),
      75,
      proxyMedia ? undefined : post.booru,
    )
  }

  return mediaSrc(fileForLevel(post, quality === 'optimised' ? 'sample' : quality), proxyMedia, post.booru)
}

function isQuality(value: unknown): value is QualityLevel {
  return typeof value === 'string' && (QUALITY_LEVELS as readonly string[]).includes(value)
}

function isKindList(value: unknown): value is MediaKind[] {
  return (
    Array.isArray(value) &&
    value.length > 0 &&
    value.every((v) => v === 'image' || v === 'gif' || v === 'video')
  )
}

function isSourceList(value: unknown): value is BooruId[] {
  return Array.isArray(value) && value.length > 0 && value.every(isBooruId)
}

function sanitiseTagMap(raw: unknown): Partial<Record<BooruId, string>> | undefined {
  if (!raw || typeof raw !== 'object') return undefined
  const out: Partial<Record<BooruId, string>> = {}
  for (const [id, value] of Object.entries(raw as Record<string, unknown>)) {
    if (isBooruId(id) && typeof value === 'string') out[id] = value
  }
  return out
}

function stripUndefined<T extends object>(obj: T): Partial<T> {
  return Object.fromEntries(Object.entries(obj).filter(([, v]) => v !== undefined)) as Partial<T>
}

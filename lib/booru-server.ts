/**
 * Server-only booru layer: builds the request for whichever API dialect the site
 * speaks, resolves credentials (environment first, then the ones the user saved
 * in their browser), optionally routes through a proxy, and normalises every
 * response into BooruPost.
 *
 * Three dialects are supported:
 *
 *   gelbooru  index.php?page=dapi&s=post&q=index&json=1&limit=&pid=&tags=
 *             pid is 0-based. Gelbooru itself wraps the result in
 *             { "@attributes": {count}, post: [] }; its clones return a bare
 *             array. Some clones omit file_url, so paths are rebuilt from
 *             directory/image/hash.
 *   danbooru  posts.json?tags=&page=&limit=   (page is 1-based, HTTP Basic auth)
 *             e621/e926 nest the files: { file:{url,width}, preview:{url}, … }
 *             and return { posts: [] }.
 *   moebooru  post.json?tags=&page=&limit=    (page is 1-based, no auth)
 */

import { BOORUS, type BooruFlavor, type BooruId } from './boorus'
import { acquire, guard, recordFailure, recordSuccess } from './rate-limit'
import type { BooruPost, MediaKind, PostsResponse } from './types'

type Raw = Record<string, unknown>

/**
 * These sites tolerate identifiable clients and ban anonymous ones. Set
 * BOORU_CONTACT to a domain or email before running this anywhere public: if
 * something you do is a problem, an admin who can reach you will write first
 * rather than block the IP.
 */
const CONTACT = process.env.BOORU_CONTACT?.trim()
const USER_AGENT = `All34/1.0 (self-hosted booru viewer${CONTACT ? `; ${CONTACT}` : ''})`

/**
 * Every upstream request goes through here, so the per-site token bucket and
 * the circuit breaker in lib/rate-limit.ts are impossible to bypass by accident.
 *
 * The breaker matters more than it looks. A site that is throttling answers 429
 * *quickly*, so fast failures never slow the bucket down — it happily keeps
 * feeding requests to something that is already telling us to stop, which is how
 * a temporary throttle escalates into a ban. A 5xx or a 429 counts as a failure;
 * a 404 does not, because that is a real answer to a real question.
 */
async function upstreamFetch(booru: BooruId, url: string, init: RequestInit): Promise<Response> {
  guard(booru)
  await acquire(booru)

  let res: Response
  try {
    // Our own cache (lib/cache.ts) owns TTLs; Next's fetch cache would only add a
    // second, invisible layer with different rules.
    res = await fetch(url, { ...init, cache: 'no-store' })
  } catch (error) {
    recordFailure(booru)
    throw error
  }

  if (res.status === 429 || res.status >= 500) recordFailure(booru)
  else recordSuccess(booru)

  return res
}
const VIDEO_RE = /\.(mp4|webm|m4v|mov)(\?|$)/i
const GIF_RE = /\.gif(\?|$)/i
export const MAX_LIMIT = 100

export class BooruError extends Error {
  status: number
  constructor(message: string, status = 502) {
    super(message)
    this.status = status
  }
}

/** Credentials the browser saved locally, forwarded per request. */
export interface Credentials {
  /** api_key, or the API key half of a login+key pair. */
  apiKey?: string
  /** user_id, or the username half of a login+key pair. */
  userId?: string
}

interface Urls {
  file: string
  sample: string
  preview: string
}

interface ServerBooruConfig {
  /** Full endpoint minus the query string. */
  endpoint: string
  postUrl: (id: string) => string
  envPrefix: string
  /** Hostnames the media proxy may fetch from (suffix match). */
  mediaHosts: string[]
  urls?: (r: Raw) => Urls
  /**
   * Prefix-search endpoints for autocomplete, tried in order until one answers
   * with rows. A list rather than one URL because these sites move the endpoint
   * around and fail *silently*: Gelbooru's `page=autocomplete2` renders the post
   * list as HTML, and the 0.2 clones answer `s=tag` in XML however you ask. The
   * tag listing is the last resort, appended automatically.
   */
  autocompleteUrls?: (term: string, limit: number) => string[]
}

const str = (v: unknown): string => (typeof v === 'string' ? v : typeof v === 'number' ? String(v) : '')
const num = (v: unknown): number => (Number.isFinite(Number(v)) ? Number(v) : 0)

/** Sites that ship absolute file/sample/preview URLs. */
const directUrls = (r: Raw): Urls => ({
  file: str(r.file_url),
  sample: str(r.sample_url) || str(r.file_url),
  preview: str(r.preview_url) || str(r.sample_url) || str(r.file_url),
})

/**
 * Gelbooru-clone fallback: rebuild the paths from directory/image/hash when the
 * API omits file_url. Thumbnails are always .jpg on these sites.
 */
function derivedUrls(origin: string) {
  return (r: Raw): Urls => {
    const dir = str(r.directory)
    const image = str(r.image)
    const hash = str(r.hash)
    const stem = image.replace(/\.[^.]+$/, '')

    const file = str(r.file_url) || (dir && image ? `${origin}/images/${dir}/${image}` : '')
    const preview =
      str(r.preview_url) ||
      (dir && (hash || stem) ? `${origin}/thumbnails/${dir}/thumbnail_${hash || stem}.jpg` : file)
    const sample = str(r.sample_url) || (r.sample && dir && hash ? `${origin}/samples/${dir}/sample_${hash}.jpg` : file)

    return { file, sample, preview }
  }
}

/**
 * Gelbooru and its 0.2 clones (rule34.xxx, safebooru, xbooru, tbib, hypnohub,
 * realbooru) ship the same jQuery-UI autocomplete helper, which returns
 * [{ label: "tag_name (1234)", value: "tag_name" }]. Some installs keep it at
 * the document root, others behind index.php — try both.
 */
const gelbooruAutocomplete = (origin: string) => (term: string, limit: number) => {
  const q = encodeURIComponent(term)
  return [
    `${origin}/autocomplete.php?q=${q}&limit=${limit}`,
    `${origin}/index.php?page=autocomplete&term=${q}`,
  ]
}

/** Moebooru's tag index does match a wildcard, so no special endpoint. */
const SERVER_BOORUS: Record<BooruId, ServerBooruConfig> = {
  gelbooru: {
    endpoint: 'https://gelbooru.com/index.php',
    postUrl: (id) => `https://gelbooru.com/index.php?page=post&s=view&id=${id}`,
    envPrefix: 'GELBOORU',
    mediaHosts: ['gelbooru.com'],
    urls: directUrls,
    autocompleteUrls: gelbooruAutocomplete('https://gelbooru.com'),
  },
  rule34: {
    endpoint: 'https://api.rule34.xxx/index.php',
    postUrl: (id) => `https://rule34.xxx/index.php?page=post&s=view&id=${id}`,
    envPrefix: 'RULE34',
    mediaHosts: ['rule34.xxx'],
    urls: directUrls,
    autocompleteUrls: gelbooruAutocomplete('https://rule34.xxx'),
  },
  safebooru: {
    endpoint: 'https://safebooru.org/index.php',
    postUrl: (id) => `https://safebooru.org/index.php?page=post&s=view&id=${id}`,
    envPrefix: 'SAFEBOORU',
    mediaHosts: ['safebooru.org'],
    urls: derivedUrls('https://safebooru.org'),
    autocompleteUrls: gelbooruAutocomplete('https://safebooru.org'),
  },
  xbooru: {
    endpoint: 'https://xbooru.com/index.php',
    postUrl: (id) => `https://xbooru.com/index.php?page=post&s=view&id=${id}`,
    envPrefix: 'XBOORU',
    mediaHosts: ['xbooru.com'],
    urls: derivedUrls('https://xbooru.com'),
    autocompleteUrls: gelbooruAutocomplete('https://xbooru.com'),
  },
  tbib: {
    endpoint: 'https://tbib.org/index.php',
    postUrl: (id) => `https://tbib.org/index.php?page=post&s=view&id=${id}`,
    envPrefix: 'TBIB',
    mediaHosts: ['tbib.org'],
    urls: derivedUrls('https://tbib.org'),
    autocompleteUrls: gelbooruAutocomplete('https://tbib.org'),
  },
  hypnohub: {
    endpoint: 'https://hypnohub.net/index.php',
    postUrl: (id) => `https://hypnohub.net/index.php?page=post&s=view&id=${id}`,
    envPrefix: 'HYPNOHUB',
    mediaHosts: ['hypnohub.net'],
    urls: derivedUrls('https://hypnohub.net'),
    autocompleteUrls: gelbooruAutocomplete('https://hypnohub.net'),
  },
  realbooru: {
    endpoint: 'https://realbooru.com/index.php',
    postUrl: (id) => `https://realbooru.com/index.php?page=post&s=view&id=${id}`,
    envPrefix: 'REALBOORU',
    mediaHosts: ['realbooru.com'],
    urls: derivedUrls('https://realbooru.com'),
    autocompleteUrls: gelbooruAutocomplete('https://realbooru.com'),
  },
  danbooru: {
    endpoint: 'https://danbooru.donmai.us/posts.json',
    postUrl: (id) => `https://danbooru.donmai.us/posts/${id}`,
    envPrefix: 'DANBOORU',
    mediaHosts: ['donmai.us'],
    autocompleteUrls: (term, limit) => {
      const q = encodeURIComponent(term)
      return [
        `https://danbooru.donmai.us/autocomplete.json?search[type]=tag_query&limit=${limit}&search[query]=${q}`,
        `https://danbooru.donmai.us/tags.json?search[order]=count&limit=${limit}&search[name_matches]=${q}*`,
      ]
    },
  },
  e621: {
    endpoint: 'https://e621.net/posts.json',
    postUrl: (id) => `https://e621.net/posts/${id}`,
    envPrefix: 'E621',
    mediaHosts: ['e621.net'],
    autocompleteUrls: (term, limit) => [
      `https://e621.net/tags/autocomplete.json?limit=${limit}&search[name_matches]=${encodeURIComponent(term)}`,
    ],
  },
  e926: {
    endpoint: 'https://e926.net/posts.json',
    postUrl: (id) => `https://e926.net/posts/${id}`,
    envPrefix: 'E926',
    mediaHosts: ['e926.net'],
    autocompleteUrls: (term, limit) => [
      `https://e926.net/tags/autocomplete.json?limit=${limit}&search[name_matches]=${encodeURIComponent(term)}`,
    ],
  },
  yandere: {
    endpoint: 'https://yande.re/post.json',
    postUrl: (id) => `https://yande.re/post/show/${id}`,
    envPrefix: 'YANDERE',
    mediaHosts: ['yande.re'],
    urls: (r) => ({
      file: str(r.file_url),
      sample: str(r.sample_url) || str(r.jpeg_url) || str(r.file_url),
      preview: str(r.preview_url) || str(r.sample_url) || str(r.file_url),
    }),
  },
  konachan: {
    endpoint: 'https://konachan.com/post.json',
    postUrl: (id) => `https://konachan.com/post/show/${id}`,
    envPrefix: 'KONACHAN',
    mediaHosts: ['konachan.com', 'konachan.net'],
    urls: (r) => ({
      file: str(r.file_url),
      sample: str(r.sample_url) || str(r.jpeg_url) || str(r.file_url),
      preview: str(r.preview_url) || str(r.sample_url) || str(r.file_url),
    }),
  },
}

export const MEDIA_HOSTS: string[] = Object.values(SERVER_BOORUS).flatMap((c) => c.mediaHosts)

export function isAllowedMediaHost(hostname: string): boolean {
  return MEDIA_HOSTS.some((host) => hostname === host || hostname.endsWith(`.${host}`))
}

function mediaKind(file: string): MediaKind {
  if (VIDEO_RE.test(file)) return 'video'
  if (GIF_RE.test(file)) return 'gif'
  return 'image'
}

/** Danbooru returns single-letter ratings; spell them out. */
const RATING_WORDS: Record<string, string> = {
  g: 'general',
  s: 'sensitive',
  q: 'questionable',
  e: 'explicit',
}

/* ── credentials ─────────────────────────────────────────────────────────── */

/**
 * Environment first, then whatever the user saved in their browser. Set
 * BOORU_PREFER_CLIENT_KEYS=1 to reverse the order.
 */
export function resolveCredentials(booru: BooruId, client: Credentials = {}): Credentials {
  const prefix = SERVER_BOORUS[booru].envPrefix
  const env: Credentials = {
    apiKey: process.env[`${prefix}_API_KEY`]?.trim() || undefined,
    userId: process.env[`${prefix}_USER_ID`]?.trim() || process.env[`${prefix}_LOGIN`]?.trim() || undefined,
  }

  const clean: Credentials = {
    apiKey: client.apiKey?.trim() || undefined,
    userId: client.userId?.trim() || undefined,
  }

  const clientFirst = process.env.BOORU_PREFER_CLIENT_KEYS === '1'
  const [primary, secondary] = clientFirst ? [clean, env] : [env, clean]

  return {
    apiKey: primary.apiKey ?? secondary.apiKey,
    userId: primary.userId ?? secondary.userId,
  }
}

export function credentialStatus(): Record<BooruId, boolean> {
  const ids = Object.keys(SERVER_BOORUS) as BooruId[]
  return Object.fromEntries(
    ids.map((id) => {
      const { apiKey, userId } = resolveCredentials(id)
      return [id, Boolean(apiKey && userId)]
    }),
  ) as Record<BooruId, boolean>
}

/** Decode the x-booru-auth header the client sends (base64url JSON). */
export function decodeCredentials(header: string | null): Credentials {
  if (!header) return {}
  try {
    const json = Buffer.from(header.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8')
    const parsed = JSON.parse(json) as Record<string, unknown>
    return {
      apiKey: typeof parsed.apiKey === 'string' ? parsed.apiKey : undefined,
      userId: typeof parsed.userId === 'string' ? parsed.userId : undefined,
    }
  } catch {
    return {}
  }
}

/* ── request ─────────────────────────────────────────────────────────────── */

/**
 * Wrap the upstream URL in a proxy template. `{url}` is replaced with the
 * encoded target; with no placeholder the encoded target is appended.
 */
function applyProxy(target: string, proxy?: string | null): string {
  const template = (proxy || process.env.BOORU_PROXY_URL || '').trim()
  if (!template) return target
  if (!/^https?:\/\//i.test(template)) {
    throw new BooruError('The proxy URL must start with http:// or https://', 400)
  }
  if (template.includes('{url}')) return template.replace('{url}', encodeURIComponent(target))
  if (template.includes('{rawUrl}')) return template.replace('{rawUrl}', target)
  return template + encodeURIComponent(target)
}

function buildRequest(
  booru: BooruId,
  tags: string,
  page: number,
  limit: number,
  creds: Credentials,
): { url: string; headers: Record<string, string> } {
  const cfg = SERVER_BOORUS[booru]
  const meta = BOORUS[booru]
  const headers: Record<string, string> = { 'User-Agent': USER_AGENT, Accept: 'application/json' }
  const params = new URLSearchParams()

  if (meta.flavor === 'gelbooru') {
    params.set('page', 'dapi')
    params.set('s', 'post')
    params.set('q', 'index')
    params.set('json', '1')
    params.set('pid', String(Math.max(page, 0)))
  } else {
    // Danbooru and Moebooru page from 1.
    params.set('page', String(Math.max(page, 0) + 1))
  }

  params.set('limit', String(Math.min(Math.max(limit, 1), MAX_LIMIT)))
  if (tags) params.set('tags', tags)

  const { apiKey, userId } = creds
  const hasBoth = Boolean(apiKey && userId)

  if (meta.auth === 'key+user') {
    if (hasBoth) {
      params.set('api_key', apiKey as string)
      params.set('user_id', userId as string)
    } else if (meta.keysRequired) {
      throw new BooruError(
        `${meta.label} needs API credentials. Add them under Settings → API credentials, or set ${cfg.envPrefix}_API_KEY and ${cfg.envPrefix}_USER_ID in .env.local.`,
        401,
      )
    }
  } else if (meta.auth === 'login+key' && hasBoth) {
    // Danbooru and e621 accept HTTP Basic; keeps the key out of the URL.
    headers.Authorization = `Basic ${Buffer.from(`${userId}:${apiKey}`).toString('base64')}`
  }

  return { url: `${cfg.endpoint}?${params.toString()}`, headers }
}

/* ── normalisation ───────────────────────────────────────────────────────── */

function extractRecords(json: unknown, flavor: BooruFlavor): { records: Raw[]; count: number | null } {
  if (Array.isArray(json)) return { records: json as Raw[], count: null }

  if (json && typeof json === 'object') {
    const obj = json as Record<string, unknown>
    // Gelbooru: { "@attributes": { count }, post: [] } — e621: { posts: [] }
    const records = Array.isArray(obj.post)
      ? (obj.post as Raw[])
      : Array.isArray(obj.posts)
        ? (obj.posts as Raw[])
        : []
    const attrs = obj['@attributes'] as Record<string, unknown> | undefined
    const count = attrs && Number.isFinite(Number(attrs.count)) ? Number(attrs.count) : null
    return { records, count }
  }

  if (flavor === 'danbooru') return { records: [], count: 0 }
  return { records: [], count: null }
}

/** e621-style nested post objects. */
function nestedUrls(r: Raw): Urls | null {
  const file = r.file as Raw | undefined
  if (!file || typeof file !== 'object') return null
  const sample = r.sample as Raw | undefined
  const preview = r.preview as Raw | undefined
  return {
    file: str(file.url),
    sample: str(sample?.url) || str(file.url),
    preview: str(preview?.url) || str(sample?.url) || str(file.url),
  }
}

function danbooruTags(r: Raw): string[] {
  const nested = r.tags as Record<string, unknown> | undefined
  if (nested && typeof nested === 'object' && !Array.isArray(nested)) {
    return Object.values(nested)
      .filter((v): v is string[] => Array.isArray(v))
      .flat()
  }
  return str(r.tag_string).split(/\s+/).filter(Boolean)
}

function normalise(r: Raw, booru: BooruId, flavor: BooruFlavor, cfg: ServerBooruConfig): BooruPost | null {
  let urls: Urls | null = null
  let tags: string[]
  let score: number
  let source: string | null

  if (flavor === 'danbooru') {
    urls =
      nestedUrls(r) ??
      ({
        file: str(r.file_url),
        sample: str(r.large_file_url) || str(r.file_url),
        preview: str(r.preview_file_url) || str(r.large_file_url) || str(r.file_url),
      } as Urls)

    tags = danbooruTags(r)
    const scoreObj = r.score as Raw | undefined
    score = typeof r.score === 'object' && scoreObj ? num(scoreObj.total) : num(r.score)
    const sources = r.sources as unknown
    source = str(r.source) || (Array.isArray(sources) ? str(sources[0]) : null) || null
  } else {
    urls = (cfg.urls ?? directUrls)(r)
    tags = str(r.tags).split(/\s+/).filter(Boolean)
    score = num(r.score)
    source = str(r.source) || null
  }

  if (!urls.file) return null

  // e621 nests dimensions; Moebooru and Gelbooru keep them flat.
  const fileObj = r.file as Raw | undefined
  const width = num(r.width) || num(r.image_width) || num(fileObj?.width)
  const height = num(r.height) || num(r.image_height) || num(fileObj?.height)

  const rating = str(r.rating)
  const created = r.created_at
  const createdAt =
    typeof created === 'number'
      ? new Date(created * 1000).toISOString()
      : typeof created === 'string'
        ? created
        : null

  const kind = mediaKind(urls.file)

  // Every dialect reports it, under three different names: Danbooru and
  // Moebooru as md5, the Gelbooru clones as hash, e621 nested in file.md5.
  const md5 = (str(r.md5) || str(r.hash) || str(fileObj?.md5)).toLowerCase() || null

  return {
    id: str(r.id),
    booru,
    fileUrl: urls.file,
    sampleUrl: kind === 'video' ? urls.file : urls.sample || urls.file,
    previewUrl: urls.preview || urls.sample || urls.file,
    width,
    height,
    tags,
    kind,
    rating: RATING_WORDS[rating] ?? rating ?? 'unknown',
    score,
    source,
    createdAt,
    isVideo: kind === 'video',
    md5,
    postUrl: cfg.postUrl(str(r.id)),
  }
}

/* ── public API ──────────────────────────────────────────────────────────── */

export interface FetchPostsOptions {
  booru: BooruId
  tags: string
  page: number
  limit: number
  proxy?: string | null
  credentials?: Credentials
}

export async function fetchPosts({
  booru,
  tags,
  page,
  limit,
  proxy,
  credentials,
}: FetchPostsOptions): Promise<PostsResponse> {
  const cfg = SERVER_BOORUS[booru]
  const meta = BOORUS[booru]
  const creds = resolveCredentials(booru, credentials)
  const { url, headers } = buildRequest(booru, tags, page, limit, creds)

  let res: Response
  try {
    res = await upstreamFetch(booru, applyProxy(url, proxy), { headers })
  } catch (cause) {
    if (cause instanceof BooruError) throw cause
    throw new BooruError(`Could not reach ${meta.domain}. ${(cause as Error).message}`, 502)
  }

  if (res.status === 401 || res.status === 403) {
    throw new BooruError(
      `${meta.label} rejected the credentials (${res.status}). Check them under Settings → API credentials.`,
      401,
    )
  }
  if (res.status === 429) {
    throw new BooruError(`${meta.label} is rate limiting this IP (429). Slow down, or set a proxy URL.`, 429)
  }
  if (!res.ok) {
    throw new BooruError(`${meta.label} answered ${res.status} ${res.statusText}`, 502)
  }

  const text = (await res.text()).trim()
  // An empty body is how the Gelbooru dialect reports "no results".
  if (!text) return { posts: [], page, count: 0, hasMore: false }

  let json: unknown
  try {
    json = JSON.parse(text)
  } catch {
    throw new BooruError(
      'Upstream did not return JSON. Check the credentials, or the proxy URL if one is configured.',
      502,
    )
  }

  const { records, count } = extractRecords(json, meta.flavor)
  const posts = records
    .map((r) => normalise(r, booru, meta.flavor, cfg))
    .filter((p): p is BooruPost => p !== null)

  return { posts, page, count, hasMore: records.length >= limit }
}

/* ── tags (autocomplete) ─────────────────────────────────────────────────── */

export interface TagSuggestion {
  name: string
  count: number
  category: number | null
}

export interface TagQuery {
  booru: BooruId
  /** Prefix to match. Omitted or empty lists the most-used tags instead. */
  term?: string
  page?: number
  limit?: number
  credentials?: Credentials
  proxy?: string | null
}

/** Tag lookup and browsing per dialect. Best-effort: never throws. */
export async function fetchTags({
  booru,
  term = '',
  page = 0,
  limit = 14,
  credentials,
  proxy,
}: TagQuery): Promise<TagSuggestion[]> {
  const cfg = SERVER_BOORUS[booru]
  const meta = BOORUS[booru]
  const creds = resolveCredentials(booru, credentials)
  const q = term.replace(/^-/, '').trim()
  const size = Math.min(Math.max(limit, 1), 100)

  const basicAuth: Record<string, string> =
    meta.auth === 'login+key' && creds.apiKey && creds.userId
      ? { Authorization: `Basic ${Buffer.from(`${creds.userId}:${creds.apiKey}`).toString('base64')}` }
      : {}

  /** One request + parse. Returns [] for anything that is not usable JSON. */
  const attempt = async (url: string, extra: Record<string, string> = {}): Promise<TagSuggestion[]> => {
    try {
      const res = await upstreamFetch(booru, applyProxy(url, proxy), {
        headers: {
          'User-Agent': USER_AGENT,
          // Some installs 406 on a JSON-only Accept, and check the referer.
          Accept: 'application/json, text/javascript, text/plain, */*',
          Referer: `${new URL(url).origin}/`,
          ...basicAuth,
          ...extra,
        },
      })
      if (!res.ok) return []

      const text = (await res.text()).trim()
      // The clones answer in XML when json is ignored, or when they have nothing.
      if (!text || text.startsWith('<')) return []
      const json: unknown = JSON.parse(text)

      const records: Raw[] = Array.isArray(json)
        ? (json as Raw[])
        : json && typeof json === 'object'
          ? ((json as Record<string, unknown>).tag as Raw[]) ?? ((json as Record<string, unknown>).tags as Raw[]) ?? []
          : []

      return records
        .map(readTag)
        .filter((t) => t.name)
        .sort((a, b) => b.count - a.count)
    } catch {
      // Autocomplete is a convenience; a failure must never surface as an error.
      return []
    }
  }

  // A prefix search prefers the site's own autocomplete endpoints: they are
  // faster, and on the Gelbooru clones the only thing that answers in JSON.
  // These sites fail silently (HTML or XML instead of an error), so walk the
  // candidates until one actually returns rows, then fall back to the listing.
  if (q && page === 0) {
    for (const url of cfg.autocompleteUrls?.(q, size) ?? []) {
      const rows = await attempt(url)
      if (rows.length > 0) return rows
    }
  }

  const rows = await attempt(listingUrl(booru, q, page, size, creds))

  // These endpoints fail silently, so say so in the dev terminal rather than
  // leaving an empty dropdown with no explanation.
  if (rows.length === 0 && q && process.env.NODE_ENV !== 'production') {
    console.warn(`[tags] ${booru}: no suggestions for "${q}" from any endpoint`)
  }

  return rows
}

/** The tag *listing* endpoint — used for browsing, and as an autocomplete fallback. */
function listingUrl(booru: BooruId, q: string, page: number, size: number, creds: Credentials): string {
  const cfg = SERVER_BOORUS[booru]
  const meta = BOORUS[booru]

  if (meta.flavor === 'gelbooru') {
    const params = new URLSearchParams({
      page: 'dapi',
      s: 'tag',
      q: 'index',
      json: '1',
      limit: String(size),
      pid: String(Math.max(page, 0)),
      orderby: 'count',
    })
    if (q) params.set('name_pattern', `${q}%`)
    if (creds.apiKey && creds.userId) {
      params.set('api_key', creds.apiKey)
      params.set('user_id', creds.userId)
    }
    return `${cfg.endpoint}?${params.toString()}`
  }

  if (meta.flavor === 'danbooru') {
    const params = new URLSearchParams({
      'search[order]': 'count',
      limit: String(size),
      page: String(Math.max(page, 0) + 1),
    })
    if (q) params.set('search[name_matches]', `${q}*`)
    return `${cfg.endpoint.replace(/posts\.json$/, 'tags.json')}?${params.toString()}`
  }

  const params = new URLSearchParams({
    order: 'count',
    limit: String(size),
    page: String(Math.max(page, 0) + 1),
  })
  if (q) params.set('name', `*${q}*`)
  return `${cfg.endpoint.replace(/post\.json$/, 'tag.json')}?${params.toString()}`
}

/**
 * One row from any of the tag shapes these sites return:
 *   listing        { name, count | post_count, category | type }
 *   autocomplete   { value, label: "tag_name (1234)", post_count?, category? }
 */
function readTag(r: Raw): TagSuggestion {
  const name = (str(r.value) || str(r.name) || str(r.antecedent_name)).replace(/\s+/g, '_')

  // Autocomplete helpers without post_count bury the number in the label.
  const label = str(r.label)
  const fromLabel = /\((\d[\d\s,.]*)\)\s*$/.exec(label)
  const count =
    num(r.count) ||
    num(r.post_count) ||
    (fromLabel ? Number(fromLabel[1].replace(/[\s,.]/g, '')) : 0)

  const rawCategory = r.category ?? r.type ?? r.category_id
  const category =
    typeof rawCategory === 'number'
      ? rawCategory
      : typeof rawCategory === 'string' && rawCategory !== ''
        ? Number.isFinite(Number(rawCategory))
          ? Number(rawCategory)
          : CATEGORY_NAMES[rawCategory.toLowerCase()] ?? null
        : null

  return { name, count, category }
}

/** Danbooru's autocomplete names its categories; the listings number them. */
const CATEGORY_NAMES: Record<string, number> = {
  general: 0,
  artist: 1,
  meta: 5,
  copyright: 3,
  character: 4,
  species: 5,
  tag: 0,
}

/**
 * The CDNs check Referer, and they want the *site* origin, not the CDN
 * subdomain: img3.gelbooru.com only serves requests refered from gelbooru.com.
 */
export function mediaHeaders(src: string): Record<string, string> {
  const { hostname, origin } = new URL(src)
  const site = MEDIA_HOSTS.find((host) => hostname === host || hostname.endsWith(`.${host}`))
  return {
    'User-Agent': USER_AGENT,
    Referer: site ? `https://${site}/` : `${origin}/`,
    Accept: '*/*',
  }
}

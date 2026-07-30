/**
 * Client-safe booru metadata. Endpoints, credentials and normalisation live in
 * lib/booru-server.ts so that no secret can be bundled into client code.
 */

export type BooruId =
  | 'gelbooru'
  | 'rule34'
  | 'safebooru'
  | 'xbooru'
  | 'tbib'
  | 'hypnohub'
  | 'realbooru'
  | 'danbooru'
  | 'e621'
  | 'e926'
  | 'yandere'
  | 'konachan'

/** Which API dialect a site speaks — see lib/booru-server.ts. */
export type BooruFlavor = 'gelbooru' | 'danbooru' | 'moebooru'

/**
 * What the site's credential pair is called.
 *   none        — no login needed
 *   key+user    — Gelbooru style: api_key + user_id in the query
 *   login+key   — Danbooru/e621 style: username + api_key, HTTP Basic
 */
export type AuthKind = 'none' | 'key+user' | 'login+key'

export interface BooruMeta {
  id: BooruId
  label: string
  domain: string
  /** One line on what the site actually holds — shown in the header chip. */
  blurb: string
  flavor: BooruFlavor
  auth: AuthKind
  /** The listing endpoint refuses to answer without credentials. */
  keysRequired: boolean
  /**
   * The site's CDN serves media cross-origin without a Referer check, so files
   * can load straight from it instead of through /api/media. Best-effort: a
   * refused request still falls back to the proxy automatically.
   */
  hotlink: boolean
  /** Where the user gets their credentials, shown in Settings. */
  keyHint?: string
}

export const BOORUS: Record<BooruId, BooruMeta> = {
  gelbooru: {
    id: 'gelbooru',
    label: 'Gelbooru',
    domain: 'gelbooru.com',
    blurb: 'Anime & manga art, the largest of the family',
    flavor: 'gelbooru',
    auth: 'key+user',
    keysRequired: true,
    // The one site here that enforces a Referer check on its image hosts.
    hotlink: false,
    keyHint: 'Account → Options → API Access Credentials',
  },
  rule34: {
    id: 'rule34',
    label: 'Rule34.xxx',
    domain: 'rule34.xxx',
    blurb: 'Explicit fan art and video, very large',
    flavor: 'gelbooru',
    auth: 'key+user',
    keysRequired: false,
    hotlink: true,
    keyHint: 'Account → Options → API key',
  },
  safebooru: {
    id: 'safebooru',
    label: 'Safebooru',
    domain: 'safebooru.org',
    blurb: 'Strictly safe-for-work anime art',
    flavor: 'gelbooru',
    auth: 'none',
    keysRequired: false,
    hotlink: true,
  },
  xbooru: {
    id: 'xbooru',
    label: 'Xbooru',
    domain: 'xbooru.com',
    blurb: 'Explicit art, Rule34 sister site',
    flavor: 'gelbooru',
    auth: 'none',
    keysRequired: false,
    hotlink: true,
  },
  tbib: {
    id: 'tbib',
    label: 'TBIB',
    domain: 'tbib.org',
    blurb: 'The Big ImageBoard — broad mixed archive',
    flavor: 'gelbooru',
    auth: 'none',
    keysRequired: false,
    hotlink: true,
  },
  hypnohub: {
    id: 'hypnohub',
    label: 'HypnoHub',
    domain: 'hypnohub.net',
    blurb: 'Single-theme niche board',
    flavor: 'gelbooru',
    auth: 'none',
    keysRequired: false,
    hotlink: true,
  },
  realbooru: {
    id: 'realbooru',
    label: 'Realbooru',
    domain: 'realbooru.com',
    blurb: 'Photographs and video, not drawings',
    flavor: 'gelbooru',
    auth: 'none',
    keysRequired: false,
    hotlink: true,
  },
  danbooru: {
    id: 'danbooru',
    label: 'Danbooru',
    domain: 'danbooru.donmai.us',
    blurb: 'Anime art with the strictest tagging',
    flavor: 'danbooru',
    auth: 'login+key',
    keysRequired: false,
    hotlink: true,
    keyHint: 'My Account → API Key → username + key. Without it: 2 tags max, no restricted posts.',
  },
  e621: {
    id: 'e621',
    label: 'e621',
    domain: 'e621.net',
    blurb: 'Furry art and animation',
    flavor: 'danbooru',
    auth: 'login+key',
    keysRequired: false,
    hotlink: true,
    keyHint: 'Account → Manage API Access. e621 also demands a descriptive User-Agent.',
  },
  e926: {
    id: 'e926',
    label: 'e926',
    domain: 'e926.net',
    blurb: 'e621 filtered to safe-for-work',
    flavor: 'danbooru',
    auth: 'login+key',
    keysRequired: false,
    hotlink: true,
    keyHint: 'Same credentials as e621.',
  },
  yandere: {
    id: 'yandere',
    label: 'yande.re',
    domain: 'yande.re',
    blurb: 'High-resolution scans and artbooks',
    flavor: 'moebooru',
    auth: 'none',
    keysRequired: false,
    hotlink: true,
  },
  konachan: {
    id: 'konachan',
    label: 'Konachan',
    domain: 'konachan.com',
    blurb: 'Anime wallpapers, desktop sizes',
    flavor: 'moebooru',
    auth: 'none',
    keysRequired: false,
    hotlink: true,
  },
}

export const BOORU_LIST: BooruMeta[] = Object.values(BOORUS)

/** Grouped for the picker. */
export const BOORU_GROUPS: { label: string; boorus: BooruMeta[] }[] = [
  { label: 'Gelbooru API', boorus: BOORU_LIST.filter((b) => b.flavor === 'gelbooru') },
  { label: 'Danbooru API', boorus: BOORU_LIST.filter((b) => b.flavor === 'danbooru') },
  { label: 'Moebooru API', boorus: BOORU_LIST.filter((b) => b.flavor === 'moebooru') },
]

export const DEFAULT_BOORU: BooruId = 'gelbooru'

export function isBooruId(value: unknown): value is BooruId {
  return typeof value === 'string' && value in BOORUS
}

/** Field labels for the credential inputs in Settings. */
export function authLabels(auth: AuthKind): { id: string; key: string } | null {
  if (auth === 'key+user') return { id: 'user_id', key: 'api_key' }
  if (auth === 'login+key') return { id: 'username', key: 'api_key' }
  return null
}

export type SortKey = 'newest' | 'score' | 'random'

/** sort: metatags differ slightly per dialect. */
export const SORTS: { key: SortKey; label: string; metatag: Record<BooruFlavor, string> }[] = [
  { key: 'newest', label: 'Newest', metatag: { gelbooru: '', danbooru: '', moebooru: '' } },
  {
    key: 'score',
    label: 'Top score',
    metatag: { gelbooru: 'sort:score:desc', danbooru: 'order:score', moebooru: 'order:score' },
  },
  {
    key: 'random',
    label: 'Random',
    metatag: { gelbooru: 'sort:random', danbooru: 'order:random', moebooru: 'order:random' },
  },
]

/** Split a raw search box value into tags; supports "-tag" exclusions. */
export function parseTags(input: string): string[] {
  return input
    .split(/[\s,]+/)
    .map((t) => t.trim())
    .filter(Boolean)
}

/** Build the `tags` query string sent upstream: user tags + sort metatag. */
export function buildTagQuery(input: string, sort: SortKey, flavor: BooruFlavor): string {
  const tags = parseTags(input)
  const metatag = SORTS.find((s) => s.key === sort)?.metatag[flavor]
  if (metatag && !tags.some((t) => t.startsWith('sort:') || t.startsWith('order:'))) tags.push(metatag)
  return tags.join(' ')
}

/**
 * SEO configuration.
 *
 * The strategy here is deliberate, and it is the opposite of what most sites in
 * this category attempt: **index the tool, not the content.**
 *
 * The posts themselves are not ours. They live on twelve other sites, which
 * already rank for them, have the inbound links, and in most cases carry the
 * canonical copy. Competing with Gelbooru for the phrase "gelbooru <tag>" is
 * unwinnable, and pages of hotlinked adult thumbnails are the fastest route to a
 * manual action — thin content built from someone else's media, with no original
 * value added. Filling a sitemap with tag permutations produces exactly that.
 *
 * What *is* ours, and what nobody else offers, is the tool: one search across
 * twelve sites, cross-site duplicate detection, per-site tag queries, your own
 * API keys. So the indexable surface is a small set of genuinely written pages
 * about that — the home page and one page per supported site — carrying no adult
 * imagery at all. They rank for intent ("search multiple booru sites at once",
 * "gelbooru and rule34 together"), they are safe for any crawler, and they are
 * pages a person would actually want to land on.
 *
 * The feed itself stays out of the index. That is not a limitation; a search
 * result page with someone else's images on it has no business being indexed.
 */

import { BOORUS, type BooruId } from './boorus'

/**
 * Canonical origin. Everything absolute is built from this, so it must be set in
 * production — a wrong canonical is worse than no canonical, and relative OG
 * images simply do not resolve for crawlers.
 */
export const SITE_URL = (process.env.NEXT_PUBLIC_SITE_URL || 'https://all34.uk').replace(/\/$/, '')

export const SITE_NAME = 'All34'

/** Under ~60 characters, or Google rewrites it. Brand last. */
export const SITE_TITLE = 'All34 — search 12 booru sites at once'

/**
 * Under ~155 characters. This is ad copy, not a summary: it appears in the
 * result and decides the click. Lead with the thing no competitor does.
 */
export const SITE_DESCRIPTION =
  'Search Gelbooru, Rule34, Danbooru, e621 and 8 more booru sites from one query. Duplicates merged across sites, different tags per site, your own API keys.'

export function canonical(path = '/'): string {
  return `${SITE_URL}${path === '/' ? '' : path}`
}

/** Per-site pages: /sites/gelbooru. The one indexable set beyond the home page. */
export function sitePath(id: BooruId): string {
  return `/sites/${id}`
}

/**
 * Written per site, not generated from a pattern.
 *
 * Twelve pages differing only in a substituted name are boilerplate, and search
 * engines treat near-duplicate pages as one — the whole set collapses to
 * whichever they pick. Each of these says something true and specific about that
 * site: how big it is, what its API does and does not allow, what it is actually
 * good for. That is what makes them worth indexing.
 */
export const SITE_COPY: Record<BooruId, { intro: string; detail: string }> = {
  gelbooru: {
    intro:
      'Gelbooru is the largest anime and manga imageboard of this family, and the reference implementation everything else on this list either copies or reacts to.',
    detail:
      'Its API needs an API key and user ID for any listing request — the one site here that will not answer anonymously. Its image hosts also check the Referer header, so All34 serves Gelbooru media through its own proxy while every other site loads directly from source.',
  },
  rule34: {
    intro:
      'Rule34.xxx is the largest explicit board covered here, with a very deep video and animation archive alongside the still art.',
    detail:
      'It runs the Gelbooru 0.2 codebase, so the query syntax is identical, but it answers without credentials — an API key only raises your rate ceiling. Its CDN serves cross-origin, so files load straight from source at full speed.',
  },
  safebooru: {
    intro:
      'Safebooru is the strictly safe-for-work anime board: everything on it is rated safe, enforced by moderation rather than by a filter you can switch off.',
    detail:
      'No account or key is needed for anything. If you want this app to stay work-safe, running Safebooru as your only source is more reliable than any rating filter, because the constraint is on the site rather than on the query.',
  },
  xbooru: {
    intro:
      'Xbooru is an explicit board and a sister site to Rule34.xxx, with substantial overlap between the two.',
    detail:
      'That overlap is the clearest case for turning on duplicate merging: searching both at once otherwise returns much of the same material twice. All34 matches posts by MD5, so identical files collapse into one result that tells you both places it exists.',
  },
  tbib: {
    intro:
      'The Big ImageBoard is an aggregator — a broad mixed archive assembled largely from other boards rather than from original uploads.',
    detail:
      'That makes it excellent for coverage and poor for novelty: it will find things that have fallen off other sites, and it will also return copies of what you have already seen. Best paired with duplicate merging on.',
  },
  hypnohub: {
    intro: 'HypnoHub is a single-theme niche board, small and tightly tagged around its subject.',
    detail:
      'Its size is the point: a tag search that returns thousands of loosely related results on a general board returns a focused set here. No key needed.',
  },
  realbooru: {
    intro: 'Realbooru indexes photographs and video rather than drawn art — the one non-illustration source here.',
    detail:
      'Because the medium is different, it responds to different tags: the character and artist tags that drive the drawn boards mostly do not apply. Search it for subject and content instead.',
  },
  danbooru: {
    intro:
      'Danbooru has the strictest and most consistent tagging of any board on this list, which makes it the best source when the precision of your query matters.',
    detail:
      'Anonymous requests are capped at two tags per search, and restricted posts are hidden. Adding a username and API key in Settings lifts both limits — the single most worthwhile credential to configure in this app.',
  },
  e621: {
    intro: 'e621 is the major furry art and animation archive, with tagging discipline close to Danbooru\u2019s.',
    detail:
      'It enforces a strict rate limit and requires a descriptive User-Agent, so All34 identifies itself on every request and throttles below the published ceiling. Credentials are optional but raise your limits.',
  },
  e926: {
    intro: 'e926 is e621 filtered to safe-for-work content — same database, same tags, same API, safe ratings only.',
    detail: 'The same account and API key work on both. Use it wherever you would use e621 but cannot show explicit results.',
  },
  yandere: {
    intro:
      'yande.re specialises in high-resolution scans and artbook material — the place to look when you want the largest available copy of something.',
    detail:
      'Files here are often very large, so the Sample resolution level is usually the right choice for browsing, with Original reserved for what you actually intend to keep. No key needed.',
  },
  konachan: {
    intro: 'Konachan is an anime wallpaper board, curated toward desktop-sized and desktop-shaped images.',
    detail:
      'Because almost everything is landscape and large, it is the one source where the Wide (16:9) card shape genuinely suits the results. No key needed.',
  },
}

/** Site name, domain and blurb in one line — used in listings and meta. */
export function siteSummary(id: BooruId): string {
  const meta = BOORUS[id]
  return `${meta.label} (${meta.domain}) — ${meta.blurb}`
}

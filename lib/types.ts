import type { BooruId } from './boorus'

/**
 * How results from several sites are ordered.
 *   mixed   — round-robin: a page from every site, interleaved
 *   grouped — one site at a time: the next starts when the previous runs out
 */
export type MixMode = 'mixed' | 'grouped'

/** What kind of file a post is, derived from the file extension. */
export type MediaKind = 'image' | 'gif' | 'video'

export const MEDIA_KINDS: { key: MediaKind; label: string }[] = [
  { key: 'image', label: 'Images' },
  { key: 'gif', label: 'GIFs' },
  { key: 'video', label: 'Video' },
]

/** The same file found on another site. See lib/dedupe.ts. */
export interface PostMirror {
  booru: BooruId
  id: string
  postUrl: string
  fileUrl: string
  width: number
  height: number
}

/** One post, normalised to the same shape for every booru. */
export interface BooruPost {
  id: string
  booru: BooruId
  /** Small thumbnail used in the grid. */
  previewUrl: string
  /** Mid-size image used in the viewer (falls back to fileUrl). */
  sampleUrl: string
  /** Original file — image or video. */
  fileUrl: string
  width: number
  height: number
  tags: string[]
  kind: MediaKind
  rating: string
  score: number
  source: string | null
  createdAt: string | null
  isVideo: boolean
  /**
   * MD5 of the file as the booru reports it. The boorus use it to reject
   * re-uploads, so it is the same string on every site that carries this file —
   * which is what makes cross-site deduplication possible. Null when a site
   * omits it.
   */
  md5: string | null
  /** Other sites carrying this exact file, largest first. Set by dedupe(). */
  mirrors?: PostMirror[]
  /** Canonical post page on the booru. */
  postUrl: string
}

export interface PostsResponse {
  posts: BooruPost[]
  page: number
  /** Total match count when the booru reports it, otherwise null. */
  count: number | null
  hasMore: boolean
}

export interface ApiError {
  error: string
}

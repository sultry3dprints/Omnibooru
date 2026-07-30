/**
 * Cross-site duplicate collapsing.
 *
 * These sites copy from each other — TBIB is largely an aggregator, and Xbooru
 * mirrors a lot of Rule34.xxx — so searching several at once returns the same
 * picture several times under different post ids. Every dialect reports an MD5
 * of the file, which the boorus themselves use to reject re-uploads, so two
 * posts sharing one is not "similar": it is byte-for-byte the same file.
 *
 * Collapsing is not hiding. The duplicate becomes a *mirror* on the post that
 * survives, which is information no single booru can give you: where else this
 * file exists, and whether one of those copies is larger than the one you are
 * looking at.
 *
 * MD5 only catches identical bytes — a re-encoded or watermarked upload has a
 * different hash and stays a separate post. Catching those needs a perceptual
 * hash computed from the pixels, which is a different feature.
 */

import type { BooruPost, PostMirror } from './types'

/**
 * Collapse posts that share an MD5, keeping the first occurrence in place.
 *
 * First-seen wins deliberately: the list grows as pages stream in, and promoting
 * a later, larger copy would change the tile's identity mid-scroll and remount
 * it. The larger copy is offered in the viewer instead, where a deliberate click
 * costs nothing.
 */
export function dedupe(posts: BooruPost[]): BooruPost[] {
  const seen = new Map<string, number>()
  const mirrors = new Map<number, PostMirror[]>()
  const out: BooruPost[] = []

  for (const post of posts) {
    // No hash: never merged. Silently dropping something because a site failed
    // to report an MD5 would be worse than showing it twice.
    if (!post.md5) {
      out.push(post)
      continue
    }

    const at = seen.get(post.md5)
    if (at === undefined) {
      seen.set(post.md5, out.length)
      out.push(post)
      continue
    }

    const host = out[at]
    if (host.booru === post.booru && host.id === post.id) continue

    const list = mirrors.get(at) ?? []
    if (list.some((m) => m.booru === post.booru && m.id === post.id)) continue

    list.push({
      booru: post.booru,
      id: post.id,
      postUrl: post.postUrl,
      fileUrl: post.fileUrl,
      width: post.width,
      height: post.height,
    })
    mirrors.set(at, list)
  }

  // Rebuild only the posts that gained a mirror, so every other tile keeps its
  // object identity and does not re-render.
  for (const [at, list] of mirrors) {
    out[at] = { ...out[at], mirrors: list.sort((a, b) => b.width * b.height - a.width * a.height) }
  }

  return out
}

/** The largest mirror, when it beats the post you are looking at. */
export function biggerMirror(post: BooruPost): PostMirror | null {
  const best = post.mirrors?.[0]
  return best && best.width * best.height > post.width * post.height ? best : null
}

'use client'

import { useEffect, useState } from 'react'
import { FilmSlate } from '@phosphor-icons/react/dist/ssr'
import { gridSrc, mediaSrc, type Settings } from '@/lib/settings'
import { BOORUS } from '@/lib/boorus'
import { useNearViewport } from '@/lib/useNearViewport'
import type { BooruPost } from '@/lib/types'

interface Props {
  post: BooruPost
  proxyMedia: boolean
  quality: Settings['gridQuality']
  /** Measured CSS width of one column — drives the requested resolution. */
  columnWidth: number
  /** Play video inline instead of showing a still — used in wide layouts. */
  inlineVideo: boolean
  /** Label the card with its site — on when more than one site is searched. */
  showSource: boolean
  /** Fixed CSS aspect-ratio for uniform grids; null keeps the post's own. */
  forcedRatio: string | null
  fit: Settings['gridFit']
  onOpen: () => void
}

export default function PostCard({
  post,
  proxyMedia,
  quality,
  columnWidth,
  inlineVideo,
  showSource,
  forcedRatio,
  fit,
  onOpen,
}: Props) {
  // The post's true ratio. Reserving the box from it before the file loads is
  // what stops the grid moving as images arrive; drawing at it is what shows the
  // whole picture without cropping or bare surface.
  const ratio = forcedRatio ?? (post.width > 0 && post.height > 0 ? `${post.width} / ${post.height}` : '3 / 4')

  // Far from the viewport the media source is dropped so the browser can free
  // the decoded bitmap. The element and its aspect-ratio box stay, so nothing
  // moves. See lib/useNearViewport.ts.
  const [cardRef, near] = useNearViewport()

  // If a source is refused (403 referer check, or the optimiser choking on an
  // odd file), fall back to the plain proxied file once.
  const [fallback, setFallback] = useState(false)
  // The fallback deliberately drops to the proxy: a direct CDN request that was
  // refused will not start working on retry.
  const src = fallback
    ? mediaSrc(post.previewUrl || post.sampleUrl, true)
    : gridSrc(post, quality, columnWidth, proxyMedia)
  useEffect(() => setFallback(false), [post.id, quality, proxyMedia])

  const onError = () => setFallback(true)

  if (post.kind === 'video' && inlineVideo) {
    return (
      <div className="thumb thumb-video" ref={cardRef} style={{ aspectRatio: ratio }}>
        <video
          src={near ? mediaSrc(post.fileUrl, proxyMedia, post.booru) : undefined}
          poster={near ? mediaSrc(post.previewUrl, proxyMedia, post.booru) : undefined}
          controls
          loop
          playsInline
          preload="metadata"
        />
        <span className="thumb-tags">
          {showSource && <span className="badge badge-site">{BOORUS[post.booru].label}</span>}
        </span>
        <button type="button" className="btn btn-secondary thumb-open" onClick={onOpen}>
          Details
        </button>
      </div>
    )
  }

  return (
    <button type="button" className="thumb" ref={cardRef} onClick={onOpen} aria-label={`Post ${post.id}`}>
      <img
        src={near ? src : undefined}
        // Empty while retired: with no src, some browsers paint the alt text.
        alt={near ? post.tags.slice(0, 6).join(', ') || `Post ${post.id}` : ''}
        // The intrinsic size as attributes, not just CSS: the browser then knows
        // the shape from the first byte of markup, before any stylesheet or file
        // has loaded, and reserves the right box straight away.
        width={post.width > 0 ? post.width : undefined}
        height={post.height > 0 ? post.height : undefined}
        loading="lazy"
        decoding="async"
        referrerPolicy="no-referrer"
        onError={onError}
        style={{ aspectRatio: ratio, objectFit: forcedRatio ? fit : undefined }}
      />

      <span className="thumb-tags">
        {showSource && <span className="badge badge-site">{BOORUS[post.booru].label}</span>}
        {post.mirrors && post.mirrors.length > 0 && (
          <span className="badge badge-mirror" title={`Also on ${post.mirrors.map((m) => BOORUS[m.booru].label).join(', ')}`}>
            +{post.mirrors.length}
          </span>
        )}
        {post.kind === 'video' && (
          <span className="badge badge-kind">
            <FilmSlate size={11} weight="fill" />
            video
          </span>
        )}
        {post.kind === 'gif' && <span className="badge badge-kind">gif</span>}
      </span>

      <span className="thumb-meta">
        <span className="thumb-score">&#9650; {post.score}</span>
        <span className="thumb-rating">{post.rating}</span>
        <span className="thumb-dims">
          {post.width}&#215;{post.height}
        </span>
      </span>
    </button>
  )
}

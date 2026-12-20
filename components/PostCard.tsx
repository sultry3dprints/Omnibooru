'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { ArrowClockwise, FilmSlate } from '@phosphor-icons/react/dist/ssr'
import { gridSrc, mediaSrc, type Settings } from '@/lib/settings'
import { BOORUS } from '@/lib/boorus'
import { clearFailed, markFailed, useRetryGeneration } from '@/lib/mediaRetry'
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

  /**
   * Load ladder: the chosen source, then the plain proxied preview, retried a
   * few times with growing gaps, then a visible "failed" state with a button.
   *
   * A 429 is a "not now", not a "never" — Gelbooru's image hosts throttle a
   * burst of requests from one server, which is why the same post loads fine on
   * its own in the viewer. Waiting and asking again is the right response.
   */
  const key = `${post.booru}:${post.id}`
  const [stage, setStage] = useState<'primary' | 'fallback' | 'failed'>('primary')
  const [auto, setAuto] = useState(0)
  const [tries, setTries] = useState(0)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)

  const src =
    stage === 'primary'
      ? gridSrc(post, quality, columnWidth, proxyMedia)
      : // The query string is ignored by /api/media; it only stops the browser
        // reusing the failed response from its own cache.
        `${mediaSrc(post.previewUrl || post.sampleUrl, true)}${tries > 0 ? `?r=${tries}` : ''}`

  const retry = useCallback(() => {
    if (timer.current) clearTimeout(timer.current)
    clearFailed(key)
    setStage('fallback')
    setAuto(0)
    setTries((t) => t + 1)
  }, [key])

  useEffect(() => {
    setStage('primary')
    setAuto(0)
  }, [post.id, quality, proxyMedia])

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current)
      clearFailed(key)
    },
    [key],
  )

  // "Retry all" from the page bar.
  const generation = useRetryGeneration()
  const seenGeneration = useRef(generation)
  useEffect(() => {
    if (generation === seenGeneration.current) return
    seenGeneration.current = generation
    if (stage === 'failed') retry()
  }, [generation, stage, retry])

  const onError = () => {
    if (stage === 'primary') {
      setStage('fallback')
      return
    }
    if (auto < 3) {
      // 1.5 s, 3 s, 6 s — long enough for a throttle window to pass.
      timer.current = setTimeout(() => {
        setAuto((a) => a + 1)
        setTries((t) => t + 1)
      }, 1500 * 2 ** auto)
      return
    }
    setStage('failed')
    markFailed(key)
  }

  // Fade in once decoded, over the card's own surface colour, so an arriving
  // image never flashes from transparent.
  const [loaded, setLoaded] = useState(false)
  useEffect(() => setLoaded(false), [src])

  const onLoad = () => {
    setLoaded(true)
    clearFailed(key)
  }

  if (stage === 'failed') {
    return (
      <div className="thumb thumb-failed" ref={cardRef} style={{ aspectRatio: ratio }}>
        <span className="thumb-failed-text">Image didn&rsquo;t load</span>
        <div className="thumb-failed-actions">
          <button type="button" className="btn btn-primary" onClick={retry}>
            <ArrowClockwise size={14} />
            Retry
          </button>
          <button type="button" className="btn btn-ghost" onClick={onOpen}>
            Open
          </button>
        </div>
        <span className="thumb-tags">
          {showSource && <span className="badge badge-site">{BOORUS[post.booru].label}</span>}
        </span>
      </div>
    )
  }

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
        onLoad={onLoad}
        data-loaded={loaded && near ? 'true' : 'false'}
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

'use client'

import { useEffect, useRef, useState } from 'react'
import {
  ArrowLeft,
  ArrowRight,
  ArrowSquareOut,
  DownloadSimple,
  Minus,
  X,
} from '@phosphor-icons/react/dist/ssr'
import { BOORUS } from '@/lib/boorus'
import { biggerMirror } from '@/lib/dedupe'
import { mediaSrc, viewerSrc, type Settings } from '@/lib/settings'
import type { BooruPost } from '@/lib/types'

interface Props {
  post: BooruPost
  proxyMedia: boolean
  /** Resolution level to load first; steps down on failure. */
  quality: Settings['viewerQuality']
  hasPrev: boolean
  hasNext: boolean
  onClose: () => void
  onPrev: () => void
  onNext: () => void
  onTagClick: (tag: string, exclude: boolean) => void
}

const LADDER: Settings['viewerQuality'][] = ['optimised', 'sample', 'original']

/** Full-screen post view: media fills the stage, metadata and tags on the right. */
export default function PostViewer({
  post,
  proxyMedia,
  quality,
  hasPrev,
  hasNext,
  onClose,
  onPrev,
  onNext,
  onTagClick,
}: Props) {
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') onClose()
      if (event.key === 'ArrowLeft' && hasPrev) onPrev()
      if (event.key === 'ArrowRight' && hasNext) onNext()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [onClose, onPrev, onNext, hasPrev, hasNext])

  const stage = useRef<HTMLDivElement | null>(null)
  const bigger = biggerMirror(post)
  const [stageWidth, setStageWidth] = useState(1280)
  useEffect(() => {
    const node = stage.current
    if (!node) return
    const observer = new ResizeObserver((entries) => {
      const width = entries[0]?.contentRect.width ?? 0
      if (width > 0) setStageWidth(Math.round(width))
    })
    observer.observe(node)
    return () => observer.disconnect()
  }, [])

  // On failure: first retry through /api/media (CDN referer checks), then step
  // one level up the ladder — optimised → sample → original.
  const [level, setLevel] = useState<Settings['viewerQuality']>(quality)
  const [proxied, setProxied] = useState(proxyMedia)
  useEffect(() => {
    setLevel(quality)
    setProxied(proxyMedia)
  }, [post.id, quality, proxyMedia])

  const src = viewerSrc(post, level, stageWidth, proxied)

  function onMediaError() {
    if (!proxied) {
      setProxied(true)
      return
    }
    const next = LADDER[LADDER.indexOf(level) + 1]
    if (next) setLevel(next)
  }

  return (
    <div className="viewer" role="dialog" aria-modal="true" aria-label={`Post ${post.id}`}>
      <div
        className="viewer-stage"
        ref={stage}
        // The letterboxed area around the media is a backdrop, so clicking it
        // closes. The media itself does not — a video's own controls live there.
        onClick={(event) => {
          if (event.target === event.currentTarget) onClose()
        }}
      >
        {post.kind === 'video' ? (
          <video key={src} src={src} controls autoPlay loop playsInline preload="auto" onError={onMediaError} />
        ) : (
          <img
            key={src}
            src={src}
            alt={post.tags.slice(0, 12).join(', ')}
            referrerPolicy="no-referrer"
            onError={onMediaError}
          />
        )}

        <div className="viewer-nav">
          <button type="button" className="btn btn-secondary btn-icon" onClick={onPrev} disabled={!hasPrev} aria-label="Previous post">
            <ArrowLeft size={17} />
          </button>
          <button type="button" className="btn btn-secondary btn-icon" onClick={onNext} disabled={!hasNext} aria-label="Next post">
            <ArrowRight size={17} />
          </button>
        </div>
      </div>

      <aside className="viewer-side">
        <div className="viewer-side-head">
          <div>
            <span className="card-kicker">{BOORUS[post.booru].label}</span>
            <h2 className="viewer-id">#{post.id}</h2>
          </div>
          <button
            type="button"
            className="btn btn-secondary btn-icon"
            onClick={onClose}
            aria-label="Close"
            title="Close (Esc, or click outside the image)"
          >
            <X size={17} />
          </button>
        </div>

        <dl className="meta">
          <Row label="Rating" value={post.rating} />
          <Row label="Score" value={String(post.score)} />
          <Row label="Size" value={post.width && post.height ? `${post.width} \u00d7 ${post.height}` : '—'} />
          <Row label="Type" value={post.kind} />
          <Row label="Loaded" value={post.kind === 'video' ? 'original' : level} />
          {post.createdAt && <Row label="Posted" value={post.createdAt.replace(/\s\+\d+\s/, ' ')} />}
        </dl>

        {post.kind !== 'video' && (
          <div className="viewer-levels">
            <span className="card-kicker">Resolution</span>
            <div className="seg" role="group" aria-label="Resolution for this post">
              {LADDER.map((option) => (
                <label key={option} className="seg-opt">
                  <input
                    type="radio"
                    name="viewer-level"
                    value={option}
                    checked={level === option}
                    onChange={() => setLevel(option)}
                  />
                  {option === 'optimised' ? 'Optimised' : option === 'sample' ? 'Sample' : 'Original'}
                </label>
              ))}
            </div>
          </div>
        )}

        <div className="viewer-actions">
          <a className="btn btn-primary" href={post.postUrl} target="_blank" rel="noreferrer noopener">
            <ArrowSquareOut size={15} />
            Open on {BOORUS[post.booru].domain}
          </a>
          <a className="btn btn-secondary" href={mediaSrc(post.fileUrl, proxied, post.booru)} target="_blank" rel="noreferrer noopener" download>
            <DownloadSimple size={15} />
            Original
          </a>
        </div>

        {post.mirrors && post.mirrors.length > 0 && (
          <div className="viewer-mirrors">
            <span className="card-kicker">
              Also on &middot; {post.mirrors.length} {post.mirrors.length === 1 ? 'site' : 'sites'}
            </span>
            <p className="tag-hint text-muted">
              {bigger
                ? `${BOORUS[bigger.booru].label} carries a larger copy of this exact file`
                : 'The same file, matched by MD5'}
            </p>
            <div className="mirror-list">
              {post.mirrors.map((mirror) => (
                <a
                  key={`${mirror.booru}-${mirror.id}`}
                  className={mirror === bigger ? 'mirror mirror-best' : 'mirror'}
                  href={mirror.postUrl}
                  target="_blank"
                  rel="noreferrer noopener"
                >
                  <span>{BOORUS[mirror.booru].label}</span>
                  {mirror.width > 0 && (
                    <span className="mirror-size">
                      {mirror.width}&times;{mirror.height}
                    </span>
                  )}
                </a>
              ))}
            </div>
          </div>
        )}

        {post.source && (
          <p className="viewer-source text-muted">
            Source:{' '}
            {/^https?:\/\//.test(post.source) ? (
              <a href={post.source} target="_blank" rel="noreferrer noopener">
                {post.source.replace(/^https?:\/\//, '').slice(0, 48)}
              </a>
            ) : (
              post.source
            )}
          </p>
        )}

        <div>
          <span className="card-kicker">Tags &middot; {post.tags.length}</span>
          <p className="tag-hint text-muted">Click to require, &minus; to exclude</p>
          <div className="tag-list">
            {post.tags.map((tag) => (
              <span className="tchip tchip-pos tchip-lg" key={tag}>
                <button
                  type="button"
                  className="tchip-name tchip-name-btn"
                  onClick={() => onTagClick(tag, false)}
                  title={`Require ${tag}`}
                >
                  {tag.replace(/_/g, ' ')}
                </button>
                <button
                  type="button"
                  className="tchip-sign"
                  onClick={() => onTagClick(tag, true)}
                  title={`Exclude ${tag}`}
                  aria-label={`Exclude ${tag}`}
                >
                  <Minus size={10} weight="bold" />
                </button>
              </span>
            ))}
          </div>
        </div>
      </aside>
    </div>
  )
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="meta-row">
      <dt className="text-muted">{label}</dt>
      <dd>{value}</dd>
    </div>
  )
}

'use client'

import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import PostCard from './PostCard'
import { FEED_WIDTHS, GRID_GAPS, GRID_RATIOS, cardRatio, type Settings } from '@/lib/settings'
import type { BooruPost } from '@/lib/types'

interface Props {
  posts: BooruPost[]
  columns: number
  proxyMedia: boolean
  quality: Settings['gridQuality']
  ratio: Settings['gridRatio']
  width: Settings['feedWidth']
  fit: Settings['gridFit']
  gap: Settings['gridGap']
  showSource: boolean
  onOpen: (index: number) => void
}

const GAP_PX: Record<Settings['gridGap'], number> = { tight: 2.8, normal: 8.4, roomy: 16.8 }

/**
 * Two layouts behind one component.
 *
 * Masonry: posts keep their aspect ratio and are greedily placed into the
 * currently shortest column — deterministic, so appending a page never
 * reshuffles what the user is already looking at.
 *
 * Fixed ratio: a plain CSS grid of identically shaped cards.
 *
 * Either way the measured column width is passed down so each card can request
 * a matching resolution.
 */
export default function MasonryGrid({
  posts,
  columns,
  proxyMedia,
  quality,
  ratio,
  width,
  fit,
  gap,
  showSource,
  onOpen,
}: Props) {
  const uniform = GRID_RATIOS[ratio].ratio
  const buckets = useMemo(() => (uniform ? null : distribute(posts, columns)), [posts, columns, uniform])

  // Applied to both layouts: a fixed-ratio card at one column is otherwise as
  // wide as the monitor, which makes every shape but masonry unusable.
  const cap = FEED_WIDTHS[width].px
  const bounds = cap ? { maxWidth: `${cap}px`, marginInline: 'auto' } : undefined

  const ref = useRef<HTMLDivElement | null>(null)
  // 0 = not measured yet. Cards are not rendered until it is, so no image is
  // ever requested at a guessed width and then re-requested at the real one —
  // that swap was the visible flicker.
  const [columnWidth, setColumnWidth] = useState(0)

  useLayoutEffect(() => {
    const node = ref.current
    if (!node) return

    // Quantised and ratcheted: the requested resolution only changes when the
    // column grows past a 160px step. A scrollbar appearing as the first page
    // fills in, or a few pixels of resize, no longer reloads every image.
    let max = 0
    const measure = (width: number) => {
      if (width <= 0) return
      const raw = (width - GAP_PX[gap] * (columns - 1)) / columns
      const stepped = Math.ceil(raw / 160) * 160
      if (stepped > max) {
        max = stepped
        setColumnWidth(stepped)
      }
    }

    measure(node.getBoundingClientRect().width)
    const observer = new ResizeObserver((entries) => measure(entries[0]?.contentRect.width ?? 0))
    observer.observe(node)
    return () => observer.disconnect()
  }, [columns, gap, width])

  const shared = {
    proxyMedia,
    quality,
    columnWidth,
    showSource,
    forcedRatio: uniform,
    fit,
  }

  const ready = columnWidth > 0

  if (uniform) {
    return (
      <div
        className="uniform"
        ref={ref}
        style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`, gap: GRID_GAPS[gap], ...bounds }}
      >
        {ready && posts.map((post, index) => (
          <PostCard
            key={`${post.booru}:${post.id}`}
            post={post}
            {...shared}
            inlineVideo={columns <= 2}
            onOpen={() => onOpen(index)}
          />
        ))}
      </div>
    )
  }

  return (
    <div
      className={columns === 1 ? 'masonry masonry-single' : 'masonry'}
      ref={ref}
      style={{ gap: GRID_GAPS[gap], ...bounds }}
    >
      {ready && buckets?.map((bucket, columnIndex) => (
        <div className="masonry-col" key={columnIndex} style={{ gap: GRID_GAPS[gap] }}>
          {bucket.map(({ post, index }) => (
            <PostCard
              key={`${post.booru}:${post.id}`}
              post={post}
              {...shared}
              inlineVideo={columns <= 2}
              onOpen={() => onOpen(index)}
            />
          ))}
        </div>
      ))}
    </div>
  )
}

interface Placed {
  post: BooruPost
  index: number
}

function distribute(posts: BooruPost[], columns: number): Placed[][] {
  const count = Math.max(1, columns)
  const buckets: Placed[][] = Array.from({ length: count }, () => [])
  const heights = new Array<number>(count).fill(0)

  posts.forEach((post, index) => {
    let target = 0
    for (let i = 1; i < count; i += 1) {
      if (heights[i] < heights[target]) target = i
    }
    buckets[target].push({ post, index })
    // The same clamp the card draws with, so the shortest-column choice is made
    // against the height that will actually appear.
    heights[target] += cardRatio(post.width, post.height)
  })

  return buckets
}

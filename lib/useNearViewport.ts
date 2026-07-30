'use client'

import { useCallback, useEffect, useRef, useState } from 'react'

/**
 * Tells a card whether it is close enough to the viewport to be worth painting.
 *
 * Infinite scroll accumulates: twenty pages is eight hundred images, and a
 * decoded bitmap costs far more memory than the file it came from — a 1200×1600
 * thumbnail is ~7 MB decoded regardless of how small the JPEG was. Long sessions
 * are exactly what a busy site produces, and the tab gets slow on the user's
 * machine no matter how well the server behaves.
 *
 * `loading="lazy"` does not help here: it governs what is fetched, not what is
 * kept. Dropping the `src` of a distant image lets the browser release the
 * bitmap; the element itself stays, holding its box through `aspect-ratio`, so
 * scroll position and layout are untouched and nothing reflows.
 *
 * Starts true deliberately. Lazy loading already keeps far-off images off the
 * network, so the first paint costs nothing extra, while starting false would
 * blank every card for a frame before the observer's first callback lands.
 */

/** How far outside the viewport a card keeps its pixels — roughly two screens. */
const MARGIN = '1500px'

const listeners = new WeakMap<Element, (near: boolean) => void>()
let shared: IntersectionObserver | null = null

/**
 * One observer for every card rather than one each: at eight hundred tiles the
 * difference between 1 and 800 observers is real, and the threshold is uniform.
 */
function observer(): IntersectionObserver | null {
  if (typeof IntersectionObserver === 'undefined') return null
  shared ??= new IntersectionObserver(
    (entries) => {
      for (const entry of entries) listeners.get(entry.target)?.(entry.isIntersecting)
    },
    { rootMargin: MARGIN },
  )
  return shared
}

export function useNearViewport(): [(node: HTMLElement | null) => void, boolean] {
  const [near, setNear] = useState(true)
  const current = useRef<HTMLElement | null>(null)

  const ref = useCallback((node: HTMLElement | null) => {
    const previous = current.current
    if (previous) {
      listeners.delete(previous)
      observer()?.unobserve(previous)
    }

    current.current = node
    if (!node) return

    listeners.set(node, setNear)
    observer()?.observe(node)
  }, [])

  useEffect(
    () => () => {
      const node = current.current
      if (!node) return
      listeners.delete(node)
      observer()?.unobserve(node)
    },
    [],
  )

  return [ref, near]
}

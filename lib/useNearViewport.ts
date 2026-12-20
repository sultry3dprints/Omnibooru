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

/** How far outside the viewport a card keeps its pixels — roughly three screens. */
const MARGIN = '2500px'

/**
 * A card must stay far away this long before its pixels are dropped. Without it,
 * scrolling back and forth across the margin drops and re-decodes the same
 * images over and over, which reads as flicker.
 */
const RETIRE_AFTER_MS = 4000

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
  const [near, setNearState] = useState(true)
  const current = useRef<HTMLElement | null>(null)
  const retire = useRef<ReturnType<typeof setTimeout> | null>(null)

  // Coming near is immediate; going far is delayed and cancelled by a return.
  const setNear = useCallback((value: boolean) => {
    if (retire.current) {
      clearTimeout(retire.current)
      retire.current = null
    }
    if (value) setNearState(true)
    else retire.current = setTimeout(() => setNearState(false), RETIRE_AFTER_MS)
  }, [])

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
  }, [setNear])

  useEffect(
    () => () => {
      if (retire.current) clearTimeout(retire.current)
      const node = current.current
      if (!node) return
      listeners.delete(node)
      observer()?.unobserve(node)
    },
    [],
  )

  return [ref, near]
}

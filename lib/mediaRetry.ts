'use client'

/**
 * A tiny shared store of grid images that gave up loading.
 *
 * Each card retries on its own first (see PostCard). What is left after that is
 * listed here, so the page can offer one "Retry all" instead of making the user
 * find and click every broken tile.
 */

import { useSyncExternalStore } from 'react'

const failed = new Set<string>()
const listeners = new Set<() => void>()
let generation = 0

function emit() {
  for (const listener of listeners) listener()
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function markFailed(key: string) {
  if (failed.has(key)) return
  failed.add(key)
  emit()
}

export function clearFailed(key: string) {
  if (!failed.delete(key)) return
  emit()
}

/** Bumps the generation; every failed card watching it starts over. */
export function retryAll() {
  failed.clear()
  generation++
  emit()
}

export function useFailedCount(): number {
  return useSyncExternalStore(subscribe, () => failed.size, () => 0)
}

export function useRetryGeneration(): number {
  return useSyncExternalStore(subscribe, () => generation, () => 0)
}

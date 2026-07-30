'use client'

import { Minus, Plus, X } from '@phosphor-icons/react/dist/ssr'

interface Props {
  /** Tags as typed, exclusions carrying their leading "-". */
  tags: string[]
  onChange: (tags: string[]) => void
  /** Shown when there are no tags at all. */
  emptyLabel?: string
  compact?: boolean
}

/**
 * Committed tags as chips, split into what must be present (+) and what must be
 * absent (−). The sign is a button: it flips a tag between include and exclude
 * without retyping it.
 */
export default function TagChips({ tags, onChange, emptyLabel, compact }: Props) {
  if (tags.length === 0) {
    return emptyLabel ? <span className="chips-empty text-muted">{emptyLabel}</span> : null
  }

  const included = tags.filter((tag) => !tag.startsWith('-'))
  const excluded = tags.filter((tag) => tag.startsWith('-'))

  function flip(tag: string) {
    const flipped = tag.startsWith('-') ? tag.slice(1) : `-${tag}`
    // Flipping onto a tag that already exists on the other side just merges.
    onChange(tags.filter((t) => t !== tag && t !== flipped).concat(flipped))
  }

  function remove(tag: string) {
    onChange(tags.filter((t) => t !== tag))
  }

  function chip(tag: string) {
    const isExcluded = tag.startsWith('-')
    const name = isExcluded ? tag.slice(1) : tag

    return (
      <span className={isExcluded ? 'tchip tchip-neg' : 'tchip tchip-pos'} key={tag}>
        <button
          type="button"
          className="tchip-sign"
          onClick={() => flip(tag)}
          title={isExcluded ? `Require ${name} instead` : `Exclude ${name} instead`}
          aria-label={isExcluded ? `Switch ${name} to required` : `Switch ${name} to excluded`}
        >
          {isExcluded ? <Minus size={10} weight="bold" /> : <Plus size={10} weight="bold" />}
        </button>

        <span className="tchip-name">{name}</span>

        <button type="button" className="tchip-x" onClick={() => remove(tag)} aria-label={`Remove ${name}`}>
          <X size={9} weight="bold" />
        </button>
      </span>
    )
  }

  return (
    <div className={compact ? 'chips chips-compact' : 'chips'}>
      {included.map(chip)}

      {excluded.length > 0 && included.length > 0 && <span className="chips-split" aria-hidden="true" />}
      {excluded.map(chip)}

      <button type="button" className="btn btn-ghost chip-clear" onClick={() => onChange([])}>
        Clear
      </button>
    </div>
  )
}

'use client'

import { SORTS, type SortKey } from '@/lib/boorus'
import { MEDIA_KINDS, type MediaKind } from '@/lib/types'

interface Props {
  sort: SortKey
  kinds: MediaKind[]
  /** Match count, shown here since the header has no room for it on a phone. */
  status: string
  onSortChange: (sort: SortKey) => void
  onKindsChange: (kinds: MediaKind[]) => void
}

/**
 * Sort order and file types, for phones only (hidden above 720px).
 *
 * These live in the header on desktop, where there is room. On a phone the
 * header has one job — search — so they move down here, under the field, where
 * the thumb already is. Not removed: the same controls, in the place they are
 * actually used, which is while judging results rather than before asking for
 * them.
 */
export default function MobileFilters({ sort, kinds, status, onSortChange, onKindsChange }: Props) {
  function toggleKind(kind: MediaKind) {
    const next = kinds.includes(kind) ? kinds.filter((k) => k !== kind) : [...kinds, kind]
    if (next.length > 0) onKindsChange(next)
  }

  return (
    <div className="mfilters">
      <div className="mfilters-row">
        <div className="seg" role="group" aria-label="Sort order">
          {SORTS.map((option) => (
            <label key={option.key} className="seg-opt">
              <input
                type="radio"
                name="msort"
                value={option.key}
                checked={sort === option.key}
                onChange={() => onSortChange(option.key)}
              />
              {option.label}
            </label>
          ))}
        </div>

        <div className="seg" role="group" aria-label="File types">
          {MEDIA_KINDS.map((option) => (
            <label key={option.key} className="seg-opt">
              <input
                type="checkbox"
                name="mkind"
                value={option.key}
                checked={kinds.includes(option.key)}
                onChange={() => toggleKind(option.key)}
              />
              {option.label}
            </label>
          ))}
        </div>
      </div>

      {status && <span className="mfilters-status text-muted">{status}</span>}
    </div>
  )
}

'use client'

import type { MixMode } from '@/lib/types'

interface Props {
  /** Number of sites searched; these controls are pointless below two. */
  count: number
  perSite: boolean
  mixMode: MixMode
  onPerSiteChange: (perSite: boolean) => void
  onMixModeChange: (mode: MixMode) => void
}

/**
 * How results from several sites are combined. The sites themselves are picked
 * in the top bar, and the per-site tag boxes live in SearchBar.
 */
export default function SourceBar({ count, perSite, mixMode, onPerSiteChange, onMixModeChange }: Props) {
  if (count < 2) return null

  return (
    <div className="sourcebar">
      <div className="sourcebar-row">
        <span className="card-kicker sourcebar-label">{count} sites</span>

        <div className="seg" role="group" aria-label="Result order">
          {(
            [
              ['mixed', 'Mixed'],
              ['grouped', 'Site by site'],
            ] as const
          ).map(([value, label]) => (
            <label key={value} className="seg-opt">
              <input
                type="radio"
                name="mixMode"
                value={value}
                checked={mixMode === value}
                onChange={() => onMixModeChange(value)}
              />
              {label}
            </label>
          ))}
        </div>

        <label className="radio sourcebar-toggle">
          <input type="checkbox" checked={perSite} onChange={(event) => onPerSiteChange(event.target.checked)} />
          <span className="dot" />
          Different tags per site
        </label>
      </div>
    </div>
  )
}

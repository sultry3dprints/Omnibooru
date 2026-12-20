'use client'

import { Gear, Plus, X } from '@phosphor-icons/react/dist/ssr'
import Logo from './Logo'
import { BOORU_GROUPS, BOORUS, SORTS, isBooruId, type BooruId, type SortKey } from '@/lib/boorus'
import { MEDIA_KINDS, type MediaKind } from '@/lib/types'

interface Props {
  /** Sites being searched, in order. The first one drives autocomplete. */
  sources: BooruId[]
  sort: SortKey
  kinds: MediaKind[]
  status: string
  /** Reflected on the gear so it reads as a toggle, not a one-way door. */
  settingsOpen: boolean
  onSourcesChange: (sources: BooruId[]) => void
  onSortChange: (sort: SortKey) => void
  onKindsChange: (kinds: MediaKind[]) => void
  onToggleSettings: () => void
}

/**
 * Sticky top bar. Left: the sites being searched — each chip names the site, its
 * domain and what it holds, and links out to it. Right: sort order and file
 * types, then the match count and settings.
 */
export default function Header({
  sources,
  sort,
  kinds,
  status,
  settingsOpen,
  onSourcesChange,
  onSortChange,
  onKindsChange,
  onToggleSettings,
}: Props) {
  const available = BOORU_GROUPS.flatMap((group) => group.boorus).filter((meta) => !sources.includes(meta.id))

  function toggleKind(kind: MediaKind) {
    const next = kinds.includes(kind) ? kinds.filter((k) => k !== kind) : [...kinds, kind]
    // Never allow an empty filter — unchecking the last one is a no-op.
    if (next.length > 0) onKindsChange(next)
  }

  function scrollTop() {
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  return (
    <header className="topbar">
      <div className="topbar-row">
        <button type="button" className="brand-btn" onClick={scrollTop} aria-label="Back to top">
          <Logo />
        </button>

        <div className="source-chips" aria-label="Sites being searched">
          {sources.map((id) => {
            const meta = BOORUS[id]
            return (
              <span className="source-chip" key={id}>
                <a
                  className="source-chip-link"
                  href={`https://${meta.domain}`}
                  target="_blank"
                  rel="noreferrer noopener"
                  title={`${meta.blurb} · ${meta.flavor} API${meta.hotlink ? '' : ' · media proxied'}`}
                >
                  <span className="source-chip-name">{meta.label}</span>
                  <span className="source-chip-blurb">{meta.blurb}</span>
                </a>

                {sources.length > 1 && (
                  <button
                    type="button"
                    className="source-chip-x"
                    aria-label={`Remove ${meta.label}`}
                    onClick={() => onSourcesChange(sources.filter((s) => s !== id))}
                  >
                    <X size={10} weight="bold" />
                  </button>
                )}
              </span>
            )
          })}

          {available.length > 0 && (
            <label className="source-add">
              <Plus size={12} weight="bold" />
              Add site
              <select
                value=""
                aria-label="Add a site to search"
                onChange={(event) => {
                  if (isBooruId(event.target.value)) onSourcesChange([...sources, event.target.value])
                }}
              >
                <option value="" disabled>
                  Add a site…
                </option>
                {BOORU_GROUPS.map((group) => {
                  const options = group.boorus.filter((meta) => !sources.includes(meta.id))
                  if (options.length === 0) return null
                  return (
                    <optgroup key={group.label} label={group.label}>
                      {options.map((meta) => (
                        <option key={meta.id} value={meta.id}>
                          {meta.label} — {meta.blurb}
                        </option>
                      ))}
                    </optgroup>
                  )
                })}
              </select>
            </label>
          )}
        </div>

        <div className="topbar-right">
          <div className="seg" role="group" aria-label="Sort order">
            {SORTS.map((option) => (
              <label key={option.key} className="seg-opt">
                <input
                  type="radio"
                  name="sort"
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
                  name="kind"
                  value={option.key}
                  checked={kinds.includes(option.key)}
                  onChange={() => toggleKind(option.key)}
                />
                {option.label}
              </label>
            ))}
          </div>

          <span className="topbar-status text-muted">{status}</span>

          <button
            type="button"
            className={settingsOpen ? 'btn btn-primary btn-icon' : 'btn btn-secondary btn-icon'}
            onClick={onToggleSettings}
            aria-label={settingsOpen ? 'Close settings' : 'Settings'}
            aria-expanded={settingsOpen}
          >
            <Gear size={17} weight={settingsOpen ? 'fill' : 'regular'} />
          </button>
        </div>
      </div>
    </header>
  )
}

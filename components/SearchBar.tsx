'use client'

import TagChips from './TagChips'
import TagSuggest from './TagSuggest'
import { BOORUS, parseTags, type BooruId } from '@/lib/boorus'
import type { Credentials } from '@/lib/settings'

interface Props {
  /** Draft of the shared box. */
  draft: string
  /** Committed shared query — what the chips reflect. */
  query: string
  /** Sites searched, in order. In per-site mode each gets its own row. */
  sources: BooruId[]
  /** Per-site drafts and committed values, keyed by site. */
  siteDrafts: Partial<Record<BooruId, string>>
  siteQueries: Partial<Record<BooruId, string>>
  /** Per-site rows replace the shared box entirely. */
  perSite: boolean
  credentials: Partial<Record<BooruId, Credentials>>
  proxyUrl: string
  onDraftChange: (value: string) => void
  onSiteDraftChange: (booru: BooruId, value: string) => void
  /** Commit the shared draft (or, in per-site mode, every site's draft). */
  onSubmit: () => void
  /** A single tag accepted from the autocomplete list. */
  onAdd: (tag: string) => void
  onSiteAdd: (booru: BooruId, tag: string) => void
  /** Enter in one site's box: commit whatever is typed there. */
  onSiteSubmit: (booru: BooruId) => void
  /** Replace the whole committed query — used by the chips. */
  onCommit: (query: string) => void
  onSiteCommit: (booru: BooruId, query: string) => void
}

/**
 * Tag search. The input adds tags; the committed ones sit below it as chips,
 * grouped into required (+) and excluded (−). Space separates several at once and
 * a leading "-" excludes. With per-site tags on, the shared box is replaced by
 * one labelled card per site, so what is being searched where is visible at a
 * glance. Sort order and file types live in the top bar.
 */
export default function SearchBar({
  draft,
  query,
  sources,
  siteDrafts,
  siteQueries,
  perSite,
  credentials,
  proxyUrl,
  onDraftChange,
  onSiteDraftChange,
  onSubmit,
  onAdd,
  onSiteAdd,
  onSiteSubmit,
  onCommit,
  onSiteCommit,
}: Props) {
  return (
    <div className={sources.length === 1 && !perSite ? 'searchbar searchbar-solo' : 'searchbar'}>
      <form
        className={perSite ? 'searchbar-stack' : 'searchbar-row'}
        onSubmit={(event) => {
          event.preventDefault()
          onSubmit()
        }}
      >
        {perSite ? (
          <>
            <div className="persite">
              {sources.map((id) => {
                const committed = parseTags(siteQueries[id] ?? '')
                return (
                  <div className="persite-row" key={id}>
                    <span className="persite-name">{BOORUS[id].label}</span>

                    <div className="persite-field">
                      <TagSuggest
                        compact
                        booru={id}
                        credentials={credentials[id]}
                        proxyUrl={proxyUrl}
                        value={siteDrafts[id] ?? ''}
                        placeholder={`Add a tag — “-” to exclude`}
                        onChange={(value) => onSiteDraftChange(id, value)}
                        onAdd={(tag) => onSiteAdd(id, tag)}
                        onSubmit={() => onSiteSubmit(id)}
                      />

                      <TagChips
                        compact
                        tags={committed}
                        emptyLabel="No tags yet"
                        onChange={(next) => onSiteCommit(id, next.join(' '))}
                      />
                    </div>
                  </div>
                )
              })}
            </div>

            <div className="searchbar-row searchbar-row-tight">
              <button type="submit" className="btn btn-primary">
                Add to every site
              </button>
            </div>
          </>
        ) : (
          <>
            <div className="searchbar-input">
              <TagSuggest
                booru={sources[0]}
                credentials={credentials[sources[0]]}
                proxyUrl={proxyUrl}
                value={draft}
                placeholder="Add a tag — prefix with - to exclude"
                onChange={onDraftChange}
                onAdd={onAdd}
                onSubmit={onSubmit}
              />
            </div>

            <button type="submit" className="btn btn-primary">
              Add
            </button>
          </>
        )}
      </form>

      {!perSite && (
        <TagChips
          tags={parseTags(query)}
          emptyLabel="No tags — showing the newest posts"
          onChange={(next) => onCommit(next.join(' '))}
        />
      )}
    </div>
  )
}

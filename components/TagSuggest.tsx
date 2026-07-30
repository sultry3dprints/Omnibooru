'use client'

import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { MagnifyingGlass } from '@phosphor-icons/react/dist/ssr'
import type { BooruId } from '@/lib/boorus'
import { encodeAuth, type Credentials } from '@/lib/settings'

interface Suggestion {
  name: string
  count: number
}

interface Props {
  booru: BooruId
  credentials?: Credentials
  value: string
  placeholder?: string
  proxyUrl?: string
  compact?: boolean
  onChange: (value: string) => void
  /** A suggestion was accepted — the parent commits it and the field clears. */
  onAdd: (tag: string) => void
  /** Enter with no suggestion highlighted: commit whatever was typed. */
  onSubmit: () => void
}

const compactNumber = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 })

/**
 * Tag input with autocomplete. The field is an *adder*: accepting a suggestion
 * hands the tag to the parent and clears the box, so what is actually being
 * searched lives in the chips below rather than in the input. Suggestions apply
 * to the last token typed, and a leading "-" (exclude) is preserved.
 */
export default function TagSuggest({
  booru,
  credentials,
  value,
  placeholder,
  proxyUrl,
  compact,
  onChange,
  onAdd,
  onSubmit,
}: Props) {
  const [items, setItems] = useState<Suggestion[]>([])
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(-1)
  const listId = useId()
  const box = useRef<HTMLDivElement | null>(null)

  const token = useMemo(() => value.split(/\s+/).pop() ?? '', [value])
  const bare = token.replace(/^-/, '')

  // The credentials object is a fresh reference on most renders; the encoded
  // string is not, so the effect below only re-runs when the keys really change.
  const auth = useMemo(() => encodeAuth(credentials), [credentials?.apiKey, credentials?.userId])

  // A monotonic id, not an AbortController: these are small JSON calls behind a
  // debounce, so letting a superseded one finish and discarding it is simpler
  // than cancelling — and it cannot produce an AbortError to handle.
  const seq = useRef(0)

  useEffect(() => {
    if (bare.length < 2) {
      setItems([])
      setOpen(false)
      return
    }

    const id = ++seq.current
    let cancelled = false

    const timer = window.setTimeout(async () => {
      try {
        const params = new URLSearchParams({ booru, q: bare })
        if (proxyUrl?.trim()) params.set('proxy', proxyUrl.trim())

        const res = await fetch(`/api/tags?${params.toString()}`, {
          headers: auth ? { 'x-booru-auth': auth } : undefined,
        })
        const data = (await res.json()) as { tags?: Suggestion[] }

        // A newer keystroke, or an unmounted input: drop the answer.
        if (cancelled || id !== seq.current) return

        const tags = (data.tags ?? []).filter((t) => t.name !== bare)
        setItems(tags)
        setActive(-1)
        setOpen(tags.length > 0)
      } catch {
        // Offline or a 500: leave the previous list standing.
      }
    }, 180)

    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [bare, booru, auth, proxyUrl])

  // Click outside closes the list.
  useEffect(() => {
    function onDown(event: MouseEvent) {
      if (!box.current?.contains(event.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', onDown)
    return () => document.removeEventListener('mousedown', onDown)
  }, [])

  function accept(suggestion: Suggestion) {
    const prefix = token.startsWith('-') ? '-' : ''
    onAdd(prefix + suggestion.name)
    // Anything typed before the completed token has already been committed by
    // the parent, so the field starts empty again.
    onChange('')
    setItems([])
    setOpen(false)
    setActive(-1)
  }

  function onKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
    if (!open || items.length === 0) {
      if (event.key === 'Enter') {
        event.preventDefault()
        onSubmit()
      }
      return
    }

    if (event.key === 'ArrowDown') {
      event.preventDefault()
      setActive((i) => (i + 1) % items.length)
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      setActive((i) => (i <= 0 ? items.length - 1 : i - 1))
    } else if (event.key === 'Enter') {
      event.preventDefault()
      if (active >= 0) accept(items[active])
      else onSubmit()
    } else if (event.key === 'Tab' && active >= 0) {
      event.preventDefault()
      accept(items[active])
    } else if (event.key === 'Escape') {
      setOpen(false)
      setActive(-1)
    }
  }

  return (
    <div className={compact ? 'suggest suggest-compact' : 'suggest'} ref={box}>
      {!compact && <MagnifyingGlass size={16} className="suggest-icon" />}

      <input
        className="input"
        type="text"
        value={value}
        placeholder={placeholder}
        aria-label="Search tags"
        aria-autocomplete="list"
        aria-controls={listId}
        aria-expanded={open}
        autoComplete="off"
        spellCheck={false}
        onChange={(event) => {
          onChange(event.target.value)
          setOpen(true)
        }}
        onFocus={() => items.length > 0 && setOpen(true)}
        onKeyDown={onKeyDown}
      />

      {open && items.length > 0 && (
        <ul className="suggest-list" id={listId} role="listbox">
          {items.map((item, index) => (
            <li key={item.name}>
              <button
                type="button"
                role="option"
                aria-selected={index === active}
                className={index === active ? 'suggest-opt suggest-opt-active' : 'suggest-opt'}
                onMouseEnter={() => setActive(index)}
                onMouseDown={(event) => {
                  event.preventDefault()
                  accept(item)
                }}
              >
                <span className="suggest-name">{item.name.replace(/_/g, ' ')}</span>
                <span className="suggest-count text-muted">{compactNumber.format(item.count)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

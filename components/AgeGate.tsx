'use client'

import { Warning } from '@phosphor-icons/react/dist/ssr'

/** Blocks the app until the visitor confirms they are of age. */
export default function AgeGate({ onConfirm }: { onConfirm: () => void }) {
  return (
    <div className="gate">
      <div className="gate-inner">
        <span className="card-kicker">
          <Warning size={13} weight="bold" style={{ display: 'inline', verticalAlign: '-2px', marginRight: 5 }} />
          Adult content
        </span>

        <h1 className="gate-title">This site shows unfiltered booru content.</h1>

        <p className="gate-body text-muted">
          Omnibooru shows results straight from twelve booru sites with no rating filter applied. They can include
          explicit material. Continue only if you are 18 or older and it is legal for you to view this where you are.
        </p>

        <div className="gate-actions">
          <button type="button" className="btn btn-primary" onClick={onConfirm}>
            I am 18 or older — enter
          </button>
          <a className="btn btn-secondary" href="https://www.wikipedia.org">
            Leave
          </a>
        </div>

        <p className="gate-note text-muted">
          Your choice is stored in this browser only. Clear site data to be asked again.
        </p>
      </div>
    </div>
  )
}

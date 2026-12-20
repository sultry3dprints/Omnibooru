'use client'

import { ArrowClockwise } from '@phosphor-icons/react/dist/ssr'
import { retryAll, useFailedCount } from '@/lib/mediaRetry'

/** Appears only while some grid images have given up; one click retries them all. */
export default function MediaRetryBar() {
  const count = useFailedCount()
  if (count === 0) return null

  return (
    <div className="retrybar" role="status">
      <span>
        {count} {count === 1 ? 'image' : 'images'} didn&rsquo;t load
      </span>
      <button type="button" className="btn btn-primary" onClick={retryAll}>
        <ArrowClockwise size={15} />
        Retry all
      </button>
    </div>
  )
}

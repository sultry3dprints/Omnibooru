'use client'

/**
 * The mark: twelve radial ticks — one per site — converging on a single point.
 * Many sources, one search. Drawn as strokes so the accent reads as a line and a
 * glow rather than a fill, per the design system.
 */
export default function Logo({ size = 22 }: { size?: number }) {
  const ticks = Array.from({ length: 12 }, (_, i) => i)

  return (
    <span className="brand">
      <svg
        className="brand-mark"
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="none"
        aria-hidden="true"
        focusable="false"
      >
        <g strokeLinecap="round">
          {ticks.map((i) => {
            const angle = (i / 12) * Math.PI * 2 - Math.PI / 2
            const inner = 6.4
            const outer = i === 0 ? 10.6 : 9.4
            return (
              <line
                key={i}
                x1={12 + Math.cos(angle) * inner}
                y1={12 + Math.sin(angle) * inner}
                x2={12 + Math.cos(angle) * outer}
                y2={12 + Math.sin(angle) * outer}
                stroke={i === 0 ? 'var(--color-accent)' : 'currentColor'}
                strokeOpacity={i === 0 ? 1 : 0.38}
                strokeWidth={i === 0 ? 2 : 1.5}
              />
            )
          })}
        </g>

        <circle cx="12" cy="12" r="3.1" stroke="var(--color-accent)" strokeWidth="1.6" />
        <circle cx="12" cy="12" r="1.05" fill="var(--color-accent)" />
      </svg>

      <span className="brand-word">
        Omni<span className="brand-word-tail">booru</span>
      </span>
    </span>
  )
}

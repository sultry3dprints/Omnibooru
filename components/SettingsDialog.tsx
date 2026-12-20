'use client'

import { useEffect, useState } from 'react'
import { Eye, EyeSlash, X } from '@phosphor-icons/react/dist/ssr'
import { BOORU_GROUPS, BOORUS, authLabels, type BooruId } from '@/lib/boorus'
import { useSettings, FEED_WIDTHS, GRID_RATIOS, type Credentials, type FeedWidth, type GridRatio } from '@/lib/settings'

interface StatusResponse {
  credentials: Record<BooruId, boolean>
  proxyConfigured: boolean
  preferClientKeys: boolean
}

/**
 * Settings live in this browser, API keys included: they are stored in
 * localStorage and forwarded per request in the x-booru-auth header. The server
 * prefers its own .env values and falls back to these — so a deployment can ship
 * keys for everyone, while a self-hoster with an empty .env just types theirs in
 * here.
 */
export default function SettingsDialog({ onClose }: { onClose: () => void }) {
  const { settings, update } = useSettings()
  const [status, setStatus] = useState<StatusResponse | null>(null)
  const [proxyDraft, setProxyDraft] = useState(settings.proxyUrl)
  const [reveal, setReveal] = useState<BooruId | null>(null)

  // Escape closes it too. On desktop that is reflex; on a phone it costs
  // nothing and the back-gesture equivalent is handled by the toggle in the bar.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  // Lock the page behind the sheet: on a phone the backdrop is the whole screen,
  // and a feed scrolling underneath a sheet is the classic mobile-web tell.
  useEffect(() => {
    const previous = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.body.style.overflow = previous
    }
  }, [])

  useEffect(() => {
    let cancelled = false
    fetch('/api/status')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!cancelled) setStatus(data)
      })
      .catch(() => undefined)
    return () => {
      cancelled = true
    }
  }, [])

  function setCredential(booru: BooruId, patch: Partial<Credentials>) {
    const current: Credentials = settings.credentials[booru] ?? { apiKey: '', userId: '' }
    const next: Credentials = { ...current, ...patch }
    const merged = { ...settings.credentials }
    if (next.apiKey.trim() || next.userId.trim()) merged[booru] = next
    else delete merged[booru]
    update({ credentials: merged })
  }

  const authBoorus = BOORU_GROUPS.flatMap((group) => group.boorus).filter((meta) => meta.auth !== 'none')

  return (
    <div className="dialog-backdrop" onMouseDown={onClose}>
      <div
        className="dialog settings"
        role="dialog"
        aria-modal="true"
        aria-label="Settings"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <div className="settings-head">
          <h2 className="dialog-title">Settings</h2>
          <button type="button" className="btn btn-secondary btn-icon" onClick={onClose} aria-label="Close settings">
            <X size={17} />
          </button>
        </div>

        <section className="settings-block">
          <span className="card-kicker">API credentials</span>
          <p className="dialog-body">
            Keys you enter here stay in this browser (localStorage) and are sent only to this app&rsquo;s own API route.
            {status?.preferClientKeys
              ? ' Your keys take priority over the server\u2019s.'
              : ' The server\u2019s .env values are used when present; yours are the fallback.'}
          </p>

          <div className="cred-cards">
            {authBoorus.map((meta) => {
              const labels = authLabels(meta.auth)!
              const saved = settings.credentials[meta.id]
              const fromEnv = status?.credentials?.[meta.id]
              const hidden = reveal !== meta.id

              return (
                <div className="cred-card" key={meta.id}>
                  <div className="cred-card-head">
                    <span className="cred-name">{meta.label}</span>
                    <span
                      className={`tag ${
                        saved?.apiKey && saved?.userId
                          ? 'tag-accent'
                          : fromEnv
                            ? 'tag-neutral'
                            : meta.keysRequired
                              ? 'tag-outline'
                              : 'tag-neutral'
                      }`}
                    >
                      {saved?.apiKey && saved?.userId
                        ? 'saved here'
                        : fromEnv
                          ? 'from server'
                          : meta.keysRequired
                            ? 'required'
                            : 'optional'}
                    </span>
                  </div>

                  <div className="cred-fields">
                    <div className="field">
                      <label htmlFor={`${meta.id}-user`}>{labels.id}</label>
                      <input
                        id={`${meta.id}-user`}
                        className="input"
                        type="text"
                        autoComplete="off"
                        spellCheck={false}
                        value={saved?.userId ?? ''}
                        onChange={(event) => setCredential(meta.id, { userId: event.target.value })}
                      />
                    </div>

                    <div className="field">
                      <label htmlFor={`${meta.id}-key`}>{labels.key}</label>
                      <div className="cred-key">
                        <input
                          id={`${meta.id}-key`}
                          className="input"
                          type={hidden ? 'password' : 'text'}
                          autoComplete="off"
                          spellCheck={false}
                          value={saved?.apiKey ?? ''}
                          onChange={(event) => setCredential(meta.id, { apiKey: event.target.value })}
                        />
                        <button
                          type="button"
                          className="btn btn-ghost btn-icon"
                          onClick={() => setReveal(hidden ? meta.id : null)}
                          aria-label={hidden ? 'Show key' : 'Hide key'}
                        >
                          {hidden ? <Eye size={16} /> : <EyeSlash size={16} />}
                        </button>
                      </div>
                    </div>
                  </div>

                  {meta.keyHint && <p className="dialog-body text-muted">{meta.keyHint}</p>}

                  {(saved?.apiKey || saved?.userId) && (
                    <button
                      type="button"
                      className="btn btn-ghost cred-clear"
                      onClick={() => {
                        const merged = { ...settings.credentials }
                        delete merged[meta.id]
                        update({ credentials: merged })
                      }}
                    >
                      Forget these keys
                    </button>
                  )}
                </div>
              )
            })}
          </div>

          <p className="dialog-body text-muted">
            Gelbooru hands you one string &mdash; <code>&amp;api_key=…&amp;user_id=…</code> &mdash; split it across the two
            fields. Boorus not listed here need no credentials.
          </p>
        </section>

        <section className="settings-block">
          <span className="card-kicker">Upstream proxy</span>
          <div className="field">
            <label htmlFor="proxy">
              Proxy URL template — <code>{'{url}'}</code> is replaced with the encoded booru request
            </label>
            <input
              id="proxy"
              className="input"
              type="url"
              inputMode="url"
              placeholder="https://your-proxy.example/?url={url}"
              value={proxyDraft}
              onChange={(event) => setProxyDraft(event.target.value)}
              onBlur={() => update({ proxyUrl: proxyDraft.trim() })}
            />
          </div>
          <p className="dialog-body text-muted">
            Leave empty to call the booru directly.{' '}
            {status?.proxyConfigured ? 'A server default (BOORU_PROXY_URL) is configured.' : 'No server default is set.'}
          </p>

          <label className="radio settings-toggle">
            <input
              type="checkbox"
              checked={settings.proxyMedia}
              onChange={(event) => update({ proxyMedia: event.target.checked })}
            />
            <span className="dot" />
            Always route media through this server
          </label>
          <p className="dialog-body text-muted">
            Off by default: most sites&rsquo; CDNs serve files directly, which is faster for you and costs your server no
            bandwidth. Gelbooru checks the referer, so its files always go through the proxy regardless. Turn this on if
            a site starts refusing direct requests.
          </p>

          <label className="radio settings-toggle">
            <input
              type="checkbox"
              checked={settings.dedupe}
              onChange={(event) => update({ dedupe: event.target.checked })}
            />
            <span className="dot" />
            Merge duplicates across sites
          </label>
          <p className="dialog-body text-muted">
            These sites copy from each other, so the same picture comes back several times when you search more than
            one. Posts sharing an MD5 are byte-for-byte the same file: they collapse into one tile marked{' '}
            <strong>+2</strong>, and the viewer lists where else the file exists &mdash; including a larger copy, if one
            of them has it. Off in <em>Site by site</em> order, which exists to show each site&rsquo;s own view.
          </p>
        </section>

        <section className="settings-block">
          <span className="card-kicker">Grid</span>
          <div className="field">
            <label htmlFor="columns">Columns — {settings.columns === 1 ? 'single, centred' : settings.columns}</label>
            <input
              id="columns"
              type="range"
              min={1}
              max={8}
              step={1}
              value={settings.columns}
              onChange={(event) => update({ columns: Number(event.target.value) })}
            />
          </div>
          <div className="field">
            <label htmlFor="perPage">Posts per request — {settings.perPage}</label>
            <input
              id="perPage"
              type="range"
              min={10}
              max={100}
              step={10}
              value={settings.perPage}
              onChange={(event) => update({ perPage: Number(event.target.value) })}
            />
          </div>

          <div className="field">
            <label>Feed width</label>
            <div className="optlist">
              {(Object.keys(FEED_WIDTHS) as FeedWidth[]).map((key) => (
                <label className="opt" key={key}>
                  <input
                    type="radio"
                    name="feedWidth"
                    value={key}
                    checked={settings.feedWidth === key}
                    onChange={() => update({ feedWidth: key })}
                  />
                  <span className="opt-body">
                    <span className="opt-label">{FEED_WIDTHS[key].label}</span>
                    <span className="opt-hint text-muted">{FEED_WIDTHS[key].hint}</span>
                  </span>
                </label>
              ))}
            </div>
            <p className="dialog-body text-muted">
              On a wide monitor an uncapped feed makes every card enormous — worst at one or two columns, where a single
              post fills the screen.
            </p>
          </div>

          <div className="field">
            <label>Card shape</label>
            <div className="optlist">
              {(Object.keys(GRID_RATIOS) as GridRatio[]).map((key) => (
                <label className="opt" key={key}>
                  <input
                    type="radio"
                    name="gridRatio"
                    value={key}
                    checked={settings.gridRatio === key}
                    onChange={() => update({ gridRatio: key })}
                  />
                  <span className="opt-body">
                    <span className="opt-label">{GRID_RATIOS[key].label}</span>
                    <span className="opt-hint text-muted">{GRID_RATIOS[key].hint}</span>
                  </span>
                </label>
              ))}
            </div>
          </div>

          {settings.gridRatio !== 'masonry' && (
            <div className="field">
              <label>How the image fills a card</label>
              <div className="seg" role="group" aria-label="Image fit">
                {(
                  [
                    ['cover', 'Crop to fill'],
                    ['contain', 'Fit whole image'],
                  ] as const
                ).map(([value, label]) => (
                  <label key={value} className="seg-opt">
                    <input
                      type="radio"
                      name="gridFit"
                      value={value}
                      checked={settings.gridFit === value}
                      onChange={() => update({ gridFit: value })}
                    />
                    {label}
                  </label>
                ))}
              </div>
            </div>
          )}

          <div className="field">
            <label>Spacing</label>
            <div className="seg" role="group" aria-label="Grid spacing">
              {(
                [
                  ['tight', 'Tight'],
                  ['normal', 'Normal'],
                  ['roomy', 'Roomy'],
                ] as const
              ).map(([value, label]) => (
                <label key={value} className="seg-opt">
                  <input
                    type="radio"
                    name="gridGap"
                    value={value}
                    checked={settings.gridGap === value}
                    onChange={() => update({ gridGap: value })}
                  />
                  {label}
                </label>
              ))}
            </div>
          </div>

          <div className="field">
            <label>Grid resolution</label>
            <div className="optlist">
              {(
                [
                  ['auto', 'Auto', 'Optimised, sized to the current column width'],
                  ['thumb', 'Thumbnail', 'The booru’s own preview, ~150px wide · 5–20 kB · soft on wide cards'],
                  ['optimised', 'Optimised', 'Re-encoded to WebP on this server at column width · 20–80 kB · sharp'],
                  ['sample', 'Sample', 'The booru’s downscaled copy, ~850px · 100–400 kB · the default'],
                  ['original', 'Original', 'The uploaded file at full resolution · 0.5–10 MB per post'],
                ] as const
              ).map(([value, label, hint]) => (
                <label className="opt" key={value}>
                  <input
                    type="radio"
                    name="gridQuality"
                    value={value}
                    checked={settings.gridQuality === value}
                    onChange={() => update({ gridQuality: value })}
                  />
                  <span className="opt-body">
                    <span className="opt-label">{label}</span>
                    <span className="opt-hint text-muted">{hint}</span>
                  </span>
                </label>
              ))}
            </div>
            <p className="dialog-body text-muted">GIFs and video always load their own file — they cannot be re-encoded.</p>
          </div>

          <div className="field">
            <label>Viewer resolution</label>
            <div className="optlist">
              {(
                [
                  ['optimised', 'Optimised', 'WebP at the stage width · fastest, near-indistinguishable'],
                  ['sample', 'Sample', 'The booru’s ~850px copy · the default, a good middle ground'],
                  ['original', 'Original', 'Full resolution · heaviest'],
                ] as const
              ).map(([value, label, hint]) => (
                <label className="opt" key={value}>
                  <input
                    type="radio"
                    name="viewerQuality"
                    value={value}
                    checked={settings.viewerQuality === value}
                    onChange={() => update({ viewerQuality: value })}
                  />
                  <span className="opt-body">
                    <span className="opt-label">{label}</span>
                    <span className="opt-hint text-muted">{hint}</span>
                  </span>
                </label>
              ))}
            </div>
            <p className="dialog-body text-muted">
              Each open post also has its own resolution switch, so you can pull the full file only when you want it.
            </p>
          </div>
        </section>

        <div className="dialog-actions">
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => {
              setProxyDraft('')
              update({
                proxyUrl: '',
                proxyMedia: false,
                columns: 1,
                perPage: 40,
                gridQuality: 'sample',
                gridRatio: 'masonry',
                feedWidth: 'medium',
                gridFit: 'cover',
                gridGap: 'normal',
                viewerQuality: 'sample',
              })
            }}
          >
            Reset view
          </button>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => {
              update({ proxyUrl: proxyDraft.trim() })
              onClose()
            }}
          >
            Done
          </button>
        </div>
      </div>
    </div>
  )
}

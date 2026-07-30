# Omnibooru

*Every booru, one search.*

A Next.js 15 (App Router, TypeScript) client for **twelve booru sites** across three API dialects, behind one normalising server layer. Masonry grid, infinite scroll, tag search with exclusions, image + video viewer. API keys stay on the server.

> 18+ — these boorus serve unfiltered adult content. The app shows an age confirmation before the first request and applies no rating filter afterwards. Respect each site's terms of service and rate limits.

Everything lives in this one folder: `app/` (pages + API routes), `lib/` (data layer), `components/` (UI), and `app/globals.css`, which carries the vendored Nocturne design tokens — no separate design-system package to install.

## Setup

```bash
cp .env.example .env.local     # then fill in the keys
npm install
npm run dev                    # http://localhost:3000
```

### Sites

| Dialect | Sites | Endpoint |
| --- | --- | --- |
| `gelbooru` | Gelbooru, Rule34.xxx, Safebooru, Xbooru, TBIB, HypnoHub, Realbooru | `index.php?page=dapi&s=post&q=index&json=1`, `pid` is 0-based |
| `danbooru` | Danbooru, e621, e926 | `posts.json?tags=&page=`, page is 1-based, HTTP Basic auth |
| `moebooru` | yande.re, Konachan | `post.json?tags=&page=`, page is 1-based |

Each site is one entry in `BOORUS` (`lib/boorus.ts`, client-safe) plus one in `SERVER_BOORUS` (`lib/booru-server.ts`, endpoint + env prefix + media hosts). The dialect handles the rest: Gelbooru wraps results in `{ "@attributes": {count}, post: [] }`, e621 in `{ posts: [] }`, the others return a bare array; clones that omit `file_url` get their paths rebuilt from `directory`/`image`/`hash`; e621 nests `file.url` and `tags.general`; Danbooru's single-letter ratings are spelled out; Moebooru's unix `created_at` is converted.

### API keys — two places, one order

**In the app.** Settings → *API credentials* lists every site that accepts a key, with the site's own field names (`api_key` + `user_id` for Gelbooru-style, `username` + `api_key` for Danbooru/e621). Values are stored in `localStorage` under `booru-client:settings:v1` and sent per request in the `x-booru-auth` header (base64url JSON, current booru only) — **not** in the query string, so keys stay out of URLs, access logs and browser history. Keys are masked with a reveal toggle, and *Forget these keys* clears them.

**On the server.** `.env.local`, named `<PREFIX>_API_KEY` / `<PREFIX>_USER_ID` — see `.env.example`.

`resolveCredentials()` takes **env first, the user's saved keys as fallback**. Set `BOORU_PREFER_CLIENT_KEYS=1` to reverse that. So: deploy with keys in `.env.local` and nobody has to type anything; deploy with an empty `.env.local` and each visitor supplies their own. Only Gelbooru hard-requires a key; Danbooru works anonymously but caps you at 2 tags per search, and Safebooru/Xbooru/TBIB/HypnoHub/Realbooru/yande.re/Konachan need nothing.

`GET /api/status` reports *whether* a key is configured — never a value.

Authenticated upstream requests are sent with `cache: 'no-store'`; only anonymous ones are cached (`BOORU_CACHE_TTL`, default 60s), so one user's results can never be served to another.

## How a request flows

```
Browser  ──►  /api/booru?booru=gelbooru&tags=…&page=0&limit=40
                 │  injects api_key + user_id from .env.local
                 │  optionally wraps the URL in a proxy template
                 ▼
              https://gelbooru.com/index.php?page=dapi&s=post&q=index&json=1&…
                 │
                 ▼  normalised to BooruPost[]
Browser  ◄──  { posts, page, count, hasMore }
```

The browser never calls a booru directly: that solves CORS (these APIs send no `Access-Control-Allow-Origin`) and keeps the credentials out of client code. All three boorus speak the same DAPI dialect — Gelbooru wraps results in `{ "@attributes": …, post: [] }`, the other two return a bare array; `extractRecords()` handles both, and Safebooru's missing `file_url` is rebuilt from `directory` / `image` / `hash`.

### The two proxies

Two separate hops, easy to confuse:

| Route | Carries | Why it exists |
| --- | --- | --- |
| `/api/booru` | the JSON API call | holds `api_key`/`user_id`, and the booru APIs send no CORS header, so the browser cannot call them itself |
| `/api/media` | the image and video bytes | the CDNs check `Referer` and answer 403 to hotlinks; also keeps `Range` requests intact so `<video>` can seek |

`/api/media` forwards `Range`, `If-None-Match` and `If-Modified-Since` upstream, and echoes `Content-Range`, `Content-Length`, `ETag`, `Last-Modified` and the real status (206 for partial content) back. **A 206 without `Content-Range` is the classic reason a proxied `<video>` shows controls but never plays** — that is what these headers fix. It also implements `HEAD`, which some players probe with first.

### External proxy URL field

Settings → **Upstream proxy** takes a template, stored per browser:

```
https://your-proxy.example/?url={url}
```

`{url}` is replaced with the URL-encoded booru request (`{rawUrl}` for unencoded; with no placeholder the encoded URL is appended). `BOORU_PROXY_URL` sets a server-wide default. Useful when the host IP is rate limited or blocked.

**Route media through this server** (also in Settings) sends thumbnails and video through `/api/media`, which adds a `Referer` and forwards `Range` requests — needed if a booru blocks hotlinking. Hosts are allow-listed, so it cannot be abused as an open proxy.

## Sections

The top bar switches between four sections:

- **Images** — the search feed (everything below).
- **Tags** — browse a site's tag list by post count, or filter it by prefix; each row shows its category (artist, character, copyright…) and adds itself to the search as **+** or **−**, jumping back to Images.
- **Comments** — recent comments per site. The Danbooru dialect has `comments.json`; the Gelbooru dialect only serves **XML** from `s=comment&q=index`, so the attributes are parsed out server-side and paged locally. Moebooru has no comment endpoint at all — the section says so instead of showing an empty list.
- **News** — no booru API serves news, so this is a link desk: each searched site's own home/news, forum, wiki, tag and comment pages, opening on the site.

## Grid options

Settings → Grid, all explained inline per option:

- **Card shape** — Masonry (every post keeps its proportions) · Square 1:1 · Portrait 4:5 · Tall 2:3 · Landscape 3:2 · Wide 16:9. Anything but Masonry switches the feed to a uniform CSS grid and adds a **crop to fill / fit whole image** choice.
- **Spacing** — tight / normal / roomy, taken from the design system's spacing steps.
- **Columns** 1–8 (1 = a single centred column) and **posts per request** 10–100.
- **Grid resolution** and **Viewer resolution**, each option annotated with where the file comes from and what it weighs.

## Resolution levels (data saving)

The booru API offers three sizes only, so the fourth step is ours:

| Level | Source | Typical weight |
| --- | --- | --- |
| `Thumbnail` | `preview_url` (~150px) | 5–20 kB, soft on wide cards |
| `Optimised` | `/api/media` through Next's image optimiser → WebP at the measured column width | ~20–80 kB, sharp |
| `Sample` | `sample_url` (~850px) | 100–400 kB |
| `Original` | `file_url` | 0.5–10 MB |

Settings has **Grid resolution** (`Auto` = optimised, sized per column) and **Viewer resolution**; every open post additionally carries its own three-way switch, so the full file is only fetched when asked for.

How `Optimised` works: `MasonryGrid` measures a column with a `ResizeObserver` and passes the width down, `optimisedSrc()` (`lib/settings.tsx`) rounds it up to the nearest width Next is allowed to emit, and the URL becomes
`/_next/image?url=/api/media/<base64url>&w=384&q=70`. The optimiser cannot send the `Referer` the booru CDNs demand, which is why it points at `/api/media` rather than at the CDN — that also keeps the source a *local* path, so only `images.localPatterns` is needed. Eight narrow columns therefore fetch 256px files while one wide column fetches 1200px: the saving scales with the layout. GIFs (must animate) and video are never re-encoded.

`/api/media` takes the target as a **base64url path segment**, not a query string, because next/image rejects local sources that carry a query.

## File type filter

The toolbar carries a three-way toggle — **Images / GIFs / Video** — any combination, all three by default (unchecking the last one is a no-op). The boorus have no dependable file-type metatag across all three sites, so the kind is derived from the file extension server-side (`mediaKind()` in `lib/booru-server.ts` sets `post.kind`) and filtered in `app/page.tsx`. If a page filters down to nothing, the scroll sentinel stays in view and pulls the next page, so the feed keeps filling itself.

GIFs load their original file in the grid (a booru's GIF *sample* is usually a static JPEG, which would not animate).

## Search

Space separates tags, `-` excludes: `1girl blue_sky -comic`. Committed tags become chips grouped into **required (+)** and **excluded (−)**, split by a divider; the sign itself is a button, so a tag flips between the two without retyping. In the viewer, clicking a tag name requires it and the **−** button excludes it. The sort control appends each dialect's own metatag (`sort:score:desc` / `order:score`). Tags in the viewer are clickable and add themselves to the query. Paging appends via `IntersectionObserver` 800px before the end, with a **Load more** button as the fallback when the sentinel never scrolls into view.

### Autocomplete

Typing two or more characters queries `/api/tags` after a 180ms debounce and lists matching tags **with their post counts**, biggest first. Completion applies to the *last* token, so `blue_sky 1gi` completes the second tag and a leading `-` is preserved. ↑/↓ move, Enter or Tab accepts, Esc closes, Enter with nothing highlighted just searches. Each dialect has its own tag endpoint (`s=tag&name_pattern=q%` / `tags.json?search[name_matches]=q*` / `tag.json?name=q*`); the route is best-effort and returns an empty list rather than an error, so typing is never interrupted.

### Searching several sites at once

The strip under the search box holds the site list. Add or remove sites freely — every site keeps its **own cursor**, so one running dry, rate limiting or erroring never stalls the others (a failed site shows a labelled line in the notice; the rest keep scrolling).

Two orderings:

- **Mixed** — round-robin: post 1 from every site, then post 2, and so on, so each site is represented near the top. Cards carry a site badge.
- **Site by site** — one site's results run out before the next begins. Each site gets its own section heading (name, domain, its tags, match count) instead of per-card badges, and the viewer's ←/→ walk straight through the sections in order.

**Different tags per site** replaces the shared search box with one labelled row per site: its own autocompleting input (suggesting against *that* site — tag vocabularies differ between boorus) plus its own +/− chips, so what is required and what is excluded is visible per site at a glance. *Search all sites* commits every row at once, or Enter commits just that row. Switching the mode on seeds each empty row from the shared query; in *Site by site* order each section heading repeats its site's +/− tags above the grid.

Per-site state lives in `lib/useFeed.ts`: `FeedSource = { booru, tags }`, one `SourceState` per source keyed by site + tags, and `loadMore()` either advances every source (mixed) or the first unfinished one (grouped).

## File map

```
app/
  layout.tsx              SettingsProvider + metadata (noindex)
  page.tsx                feed: age gate, search state, infinite scroll, viewer
  globals.css             Nocturne tokens + components, then the app layer
  api/booru/route.ts      the proxy: validates input, calls fetchPosts()
  api/media/route.ts      optional media pass-through (allow-listed hosts)
  api/status/route.ts     which credentials are configured (booleans only)
  api/tags/route.ts       tag autocomplete with counts, per dialect
lib/
  boorus.ts               client-safe metadata, dialects, sort metatags, tag parsing
  booru-server.ts         endpoints, credentials, proxy template, normalisation, fetchTags
  types.ts                BooruPost, PostsResponse, MediaKind, MixMode
  settings.tsx            localStorage settings + credentials + resolution ladder
  useFeed.ts              multi-site paged feed: per-source cursors, mixed/grouped merge
components/
  AgeGate.tsx  Header.tsx  SearchBar.tsx  TagSuggest.tsx  SourceBar.tsx
  MasonryGrid.tsx  PostCard.tsx  PostViewer.tsx  SettingsDialog.tsx
```

## Adding another booru

Two entries, no new code, as long as the site speaks one of the three dialects:

1. `lib/boorus.ts` → add the id to `BooruId` and an entry to `BOORUS` (`flavor`, `auth`, `keysRequired`, optional `keyHint`). `BOORU_LIST` and the grouped picker derive themselves.
2. `lib/booru-server.ts` → add a `SERVER_BOORUS` entry: `endpoint`, `postUrl`, `envPrefix`, `mediaHosts`, and `urls` (`directUrls` when the API ships absolute URLs, `derivedUrls(origin)` for a Gelbooru clone that omits them, omit entirely for the Danbooru dialect).

A site on a fourth dialect needs a `flavor` of its own: a branch in `buildRequest()` (query params, paging base, auth) and one in `normalise()`.

## Notes

- **Media is routed through `/api/media` by default.** The Gelbooru and Rule34 CDNs check `Referer` and answer 403 to hotlinked `<img src>`, which is why thumbnails can stay blank while the API call itself succeeds. The pass-through sends the site origin as referer and forwards `Range` for video; if you turn it off in Settings, each image still retries through it once on error.
- Thumbnails, GIFs and video all fall back to the plain `/api/media` file if a resolution level fails to load.
- The column slider goes down to **1**: one centred column, up to 1280px. At 1–2 columns video posts play **inline** in the feed instead of showing a still.
- Thumbnails use plain `<img loading="lazy">`; `next/image` would proxy every thumbnail through the optimizer, which is slower and pointless here. Hosts are already allow-listed in `next.config.ts` if you switch.
- Upstream responses are cached for `BOORU_CACHE_TTL` seconds (default 60) via `fetch(..., { next: { revalidate } })`.
- Inter is loaded with `@import` in `globals.css` (vendored from the design system). Swap to `next/font/google` if you want it self-hosted.
- Styling follows the Nocturne design system: dark ground `#161826`, single blurple accent `#9184d9`, outlined buttons, 8px radii, 0.7× density spacing. Take every value from the `--color-*` / `--space-*` / `--radius-*` / `--shadow-*` variables at the top of `globals.css`.

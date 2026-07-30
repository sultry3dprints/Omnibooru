# Deploying Omnibooru

The short answer: **a VPS or dedicated box with a large included traffic quota, behind a caching reverse proxy — not a serverless platform.** Below is why, with the numbers, and what changes at each scale.

## Why hosting choice is decided by bandwidth

Omnibooru is not a normal web app. Every image and video byte a visitor sees passes **through your server**, twice over:

- `/api/media` proxies the file because the booru CDNs check `Referer` and answer 403 to hotlinked requests.
- `/_next/image` re-encodes it to WebP (the "Optimised" resolution level).

So the cost driver is egress, not CPU or requests.

### Per-session estimate

| | Weight |
| --- | --- |
| One grid page, 40 posts, Optimised (~50 kB each) | ~2 MB |
| A session scrolling 5 pages | ~10 MB |
| Opening 5 posts at Original | ~10 MB |
| **Realistic session total** | **10–20 MB** |

| Daily sessions | Egress/day | Egress/month |
| --- | --- | --- |
| 5,000 | ~75 GB | **~2.2 TB** |
| 20,000 | ~300 GB | **~9 TB** |
| 100,000 | ~1.5 TB | **~45 TB** |

45 TB/month sustained is ~140 Mbit/s average, with peaks several times that.

### What that rules out

**Vercel, Netlify, and friends are the wrong shape here.** Bandwidth past the included tier is billed per GB (roughly $0.15/GB on Vercel Pro at the time of writing) and image optimisation is billed per transformation. At 2.2 TB/month you are paying hundreds of dollars; at 45 TB/month the arithmetic stops being funny. Serverless pricing assumes your bytes come from someone else's CDN — but the whole reason `/api/media` exists is that the booru CDNs won't serve your users directly.

They are also a poor fit for two smaller reasons: streaming a large video body through a serverless function fights the platform's response limits, and the image optimiser wants a warm local disk cache that a stateless function doesn't have.

## The recommendation, by scale

### Up to ~5k sessions/day — one VPS

One small server, the `deploy/` compose file, done.

- **Hetzner Cloud** CX23 / CPX21 class, ~€5–8/month, **20 TB traffic included** in the EU, and overage is about €1 per further TB. This is the standout on price-per-TB and comfortably covers 2.2 TB.
- Alternatives with generous or unmetered quotas: **Netcup**, **OVH**, **Contabo**, **Hetzner auction dedicated**.
- 2 vCPU / 4 GB RAM is plenty. The image optimiser is the only real consumer; give it the disk cache below and it stays idle.

### ~20k sessions/day — same box, bigger cache

9 TB/month still fits inside a Hetzner Cloud allowance. Move to 4 vCPU / 8 GB, and give nginx **100–200 GB of cache disk**. Cache hit ratio is the whole game at this point (see below).

### ~100k sessions/day — dedicated, unmetered

45 TB/month needs either a few nodes or one box with unmetered gigabit:

- **Hetzner dedicated** (incl. the server auction) — unmetered 1 Gbit/s, €35–80/month. One machine does this comfortably.
- **OVH / SoYouStart / Kimsufi** — unmetered, similar money.
- **Scaleway Dedibox** — unmetered options.
- If you'd rather scale horizontally: 2–3 VPS nodes behind a load balancer. The app is **fully stateless** (all user state is in the visitor's `localStorage`, credentials arrive per request in the `x-booru-auth` header), so you can run N replicas with no session affinity and no shared database. Only the nginx cache is node-local, which just means each node warms its own.

### Do not put a general CDN in front of the media

Tempting, and it works technically — but caching tens of TB of images and video on a CDN's cheap/free tier generally violates the "cache mostly HTML" clause in their terms (Cloudflare's §2.8 is the well-known one). If you want a CDN for the media, use one that sells bandwidth honestly: **Bunny.net** (~$0.01/GB), **Cloudflare R2 + Cache Reserve**, or a provider's own object storage with CDN. At 45 TB/month Bunny is roughly $450 — compare that against one unmetered dedicated box and decide.

Using Cloudflare purely in front of the **HTML and API** (proxying, TLS, DDoS protection) while media is served direct from origin is fine and recommended.

## The cache is what makes this affordable

`deploy/nginx.conf` puts a disk cache in front of `/api/media` and `/_next/image`. Both are immutable per URL — a booru file at a given URL never changes — so a warm cache turns a repeat request into a local disk read.

Popular tags mean heavy overlap between visitors. In practice you should see **60–85% hit rates**, which cuts *upstream* traffic (your server → booru CDN) by that much. It does not reduce egress to your users, but it does make you a good citizen toward the boorus, and it protects you when they rate limit.

Three settings matter:

- `max_size` — as much disk as you can spare. 50 GB ≈ 1M optimised thumbnails.
- `proxy_cache_lock on` — under a thundering herd, one upstream fetch per URL instead of hundreds.
- `proxy_cache_use_stale` — keep serving cached bytes when a booru is down or throttling.

Watch `X-Cache-Status` in the response headers to see it working.

## API rate limits will bite before bandwidth does

Bytes are a money problem; the booru APIs are a *ban* problem. One shared API key doing 100k users' worth of searches is exactly what rate limiting exists to stop.

- Set **`BOORU_PREFER_CLIENT_KEYS=1`** (already in the compose file). Each visitor's own key, entered in Settings and sent per request, then does the work — your server IP still makes the request, but the quota is theirs.
- Leave `.env.local` keys **empty** at scale, so nobody rides on yours.
- Keep `BOORU_CACHE_TTL` at 60s or higher. Anonymous API responses are cached; authenticated ones deliberately are not (`cache: 'no-store'`), so one user's results can never be served to another.
- The per-IP `limit_req` zones in the nginx config exist for scrapers, which are the realistic abuse case: a human scrolling generates ~40 image requests and one API call per page.
- If a booru blocks your host's IP outright, that is what the **proxy URL** field in Settings (and `BOORU_PROXY_URL`) is for.

## Before you go live

- **Check the provider's AUP.** This app serves unfiltered adult content. Most European hosts allow legal adult material, but several US providers and most PaaS platforms prohibit it — read the acceptable-use policy rather than finding out via a suspension email.
- **TLS.** Put Caddy in front instead of nginx if you want automatic certificates with zero config, or add certbot to the nginx container. The supplied config listens on port 80 only, assuming something terminates TLS ahead of it.
- The app sets `robots: { index: false }` — it is not meant to be indexed as a public mirror.
- You are running a proxy for other people's content. Know your jurisdiction's position on that, and keep the media host allow-list intact (`MEDIA_HOSTS` in `lib/booru-server.ts`) so `/api/media` can never be used as an open proxy.

## Deploying the supplied config

```bash
cp .env.example .env.local        # keys optional; empty is correct at scale
docker compose -f deploy/docker-compose.yml up -d --build
```

Then point a domain at the host and terminate TLS in front. To scale up later, raise `max_size` in `deploy/nginx.conf`, give the container more disk, and add replicas of the `app` service — nothing in the application needs to change.

# SEO

## The strategy, and why it is what it is

The obvious move for a site like this is to generate thousands of tag pages — `/gelbooru/blue_sky`, `/rule34/<character>` — and let the long tail bring traffic. **Do not do this.** Those pages would be built entirely from other people's images, with nothing original added. Search engines have a name for that (scraped or thin content), it is one of the few things that draws a *manual* penalty rather than a quiet demotion, and the penalty applies to the whole domain. You would also be competing against Gelbooru for the phrase "gelbooru \<tag\>", which is not a fight anyone wins.

So this implementation indexes **the tool, not the content**:

| Indexed | Not indexed |
| --- | --- |
| `/` — the app, with a written description | Any search result (`/?q=`, `/?tags=`) |
| `/sites` — the twelve supported sites | Everything under `/api/` |
| `/sites/<booru>` — one written page each | The posts themselves, which belong to other sites |

Fourteen URLs in the sitemap. That is deliberate: fourteen pages someone actually wrote beat fourteen thousand generated ones, and the queries they target — *"search multiple booru sites at once"*, *"does the danbooru api need a key"*, *"gelbooru and rule34 in one search"* — are ones nobody else is answering. There is no incumbent to outrank, because the thing you built does not exist elsewhere.

Each `/sites/<booru>` page carries hand-written copy in `lib/seo.ts` (`SITE_COPY`). **Keep it that way.** Twelve pages differing only by a substituted name are near-duplicates, and search engines collapse near-duplicates into whichever one they prefer — losing eleven. If you add a site, write two real sentences about it.

## Set this before you deploy

```bash
NEXT_PUBLIC_SITE_URL=https://all34.uk
```

Everything absolute derives from it: canonical tags, `sitemap.xml`, `robots.txt`, Open Graph URLs.

It is a `NEXT_PUBLIC_` variable, which means it is **inlined into the bundle at build time**, not read at startup. Setting it in compose's `environment:` block does nothing. It must be a build arg — the Dockerfile and `docker-compose.yml` are already wired for it:

```bash
NEXT_PUBLIC_SITE_URL=https://all34.uk docker compose up -d --build
```

Change the domain later and you must rebuild, not restart. A build without it ships `localhost:3000` as your canonical URL to every crawler, which is worse than having no canonical at all.

## Adult content labelling

`app/layout.tsx` sets two things most sites in this category skip:

```html
<meta name="rating" content="adult">
<meta name="RATING-CONTENT" content="RTA-5042-1996-1400-1577-RTA">
```

This is an SEO measure as much as a legal one. Declaring the rating gets the site **correctly classified** by SafeSearch and family filters rather than guessed at, and unlabelled adult content is treated considerably more harshly than labelled adult content. It costs nothing: the audience searching for this is not browsing with SafeSearch on.

`max-image-preview: none` is also set, so Google never shows a thumbnail from this domain in results. On an adult aggregator that is what you want.

## What is in place

- **Metadata** — title template, description, canonical, Open Graph, Twitter card, `metadataBase`.
- **`robots.txt`** (`app/robots.ts`) — allows the content pages, blocks `/api/` and query-string feeds.
- **`sitemap.xml`** (`app/sitemap.ts`) — the fourteen real URLs.
- **Structured data** — `WebSite` + `SearchAction` (tells Google this is a search tool and how to query it), `WebApplication`, plus `BreadcrumbList` and `FAQPage` on each site page. The FAQ blocks answer real questions people search for verbatim.
- **Internal links** (`components/SiteFooter.tsx`) — this is not decoration. A page nothing links to is a page a crawler never finds; a sitemap entry is a hint, not a path. Those twelve footer links are what actually get `/sites/*` indexed.
- **Static generation** — every site page is prerendered at build time, so crawlers get complete HTML with no JavaScript execution.

## After launch

1. **Google Search Console** and **Bing Webmaster Tools** — verify the domain, submit `/sitemap.xml`. Bing matters more than usual here; it is markedly less restrictive about adult material, and it feeds DuckDuckGo.
2. Check **Coverage** in Search Console after a week. Anything reported as *Crawled — currently not indexed* is a page that needs better copy, not more links.
3. Do not buy links, and do not post the URL across forums in a burst. For a domain in this category that is the fastest way to look like spam.

Realistically: a new domain here takes months, and most early traffic will come from being genuinely useful and shared, not from search. The SEO work is what lets that compound rather than being wasted.

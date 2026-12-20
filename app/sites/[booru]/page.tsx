import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { BOORUS, isBooruId, type BooruId } from '@/lib/boorus'
import { SITE_COPY, SITE_URL, canonical, sitePath } from '@/lib/seo'

/**
 * One page per supported site — the indexable surface of this app.
 *
 * These are statically generated, server-rendered and carry no imagery from the
 * booru at all. That is what makes them both safe to index and genuinely useful:
 * someone searching "does danbooru api need a key" or "gelbooru and rule34 in
 * one search" gets a page that answers, rather than a wall of thumbnails.
 */

export function generateStaticParams() {
  return (Object.keys(BOORUS) as BooruId[]).map((booru) => ({ booru }))
}

export async function generateMetadata({ params }: { params: Promise<{ booru: string }> }): Promise<Metadata> {
  const { booru } = await params
  if (!isBooruId(booru)) return {}

  const meta = BOORUS[booru]
  const title = `Search ${meta.label} — and 11 other booru sites at once`

  return {
    title,
    description: `${meta.blurb}. Search ${meta.domain} alongside Gelbooru, Rule34 and Danbooru in one query, with duplicates merged across sites.`,
    alternates: { canonical: canonical(sitePath(booru)) },
    openGraph: {
      type: 'article',
      title,
      description: `${meta.blurb}. Searchable from All34 alongside eleven other sites.`,
      url: canonical(sitePath(booru)),
    },
  }
}

export default async function SitePage({ params }: { params: Promise<{ booru: string }> }) {
  const { booru } = await params
  if (!isBooruId(booru)) notFound()

  const meta = BOORUS[booru]
  const copy = SITE_COPY[booru]

  const dialect =
    meta.flavor === 'gelbooru'
      ? 'Gelbooru 0.2 — page/pid query parameters, zero-based paging'
      : meta.flavor === 'danbooru'
        ? 'Danbooru — posts.json, one-based paging, HTTP Basic auth'
        : 'Moebooru — post.json, one-based paging'

  const jsonLd = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'BreadcrumbList',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: 'All34', item: SITE_URL },
          { '@type': 'ListItem', position: 2, name: 'Supported sites', item: `${SITE_URL}/sites` },
          { '@type': 'ListItem', position: 3, name: meta.label, item: `${SITE_URL}${sitePath(booru)}` },
        ],
      },
      {
        '@type': 'FAQPage',
        mainEntity: [
          {
            '@type': 'Question',
            name: `Does the ${meta.label} API need an API key?`,
            acceptedAnswer: {
              '@type': 'Answer',
              text: meta.keysRequired
                ? `Yes. ${meta.label} will not answer a listing request without credentials. Add them in All34's Settings; they are stored in your own browser.`
                : meta.auth === 'none'
                  ? `No. ${meta.label} answers API requests anonymously, so nothing needs configuring.`
                  : `No, but a key helps. ${meta.label} answers anonymously with lower limits; adding credentials in Settings raises them.`,
            },
          },
          {
            '@type': 'Question',
            name: `Can I search ${meta.label} and other booru sites at the same time?`,
            acceptedAnswer: {
              '@type': 'Answer',
              text: `Yes. All34 searches up to twelve sites from one query, and can use different tags on each. Posts that exist on more than one site are matched by MD5 and shown once, with the other locations listed.`,
            },
          },
        ],
      },
    ],
  }

  return (
    <main className="page">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />

      <nav className="crumbs" aria-label="Breadcrumb">
        <Link href="/">All34</Link>
        <span aria-hidden="true">/</span>
        <Link href="/sites">Supported sites</Link>
        <span aria-hidden="true">/</span>
        <span>{meta.label}</span>
      </nav>

      <header className="page-head">
        <span className="card-kicker">{meta.domain}</span>
        <h1>Search {meta.label} with eleven other sites at once</h1>
        <p className="page-lede">{copy.intro}</p>
      </header>

      <section className="page-section">
        <p className="page-body">{copy.detail}</p>
      </section>

      <section className="page-section">
        <h2>What you need to know</h2>
        <dl className="factlist">
          <div className="fact">
            <dt>Account</dt>
            <dd>
              {meta.keysRequired
                ? 'Required — the API returns nothing without credentials'
                : meta.auth === 'none'
                  ? 'Not needed at all'
                  : 'Optional — raises rate limits and lifts search restrictions'}
            </dd>
          </div>
          <div className="fact">
            <dt>API dialect</dt>
            <dd>{dialect}</dd>
          </div>
          <div className="fact">
            <dt>Media delivery</dt>
            <dd>
              {meta.hotlink
                ? 'Direct from the site’s own CDN — nothing is proxied, so files load at full speed'
                : 'Proxied, because the image hosts check the Referer header and refuse direct requests'}
            </dd>
          </div>
          {meta.keyHint && (
            <div className="fact">
              <dt>Where to get a key</dt>
              <dd>{meta.keyHint}</dd>
            </div>
          )}
        </dl>
      </section>

      <section className="page-section">
        <h2>How All34 searches it</h2>
        <ul className="page-list">
          <li>
            <strong>Combine it with other sites.</strong> Add any of the other eleven and one query hits them all,
            results interleaved or grouped site by site.
          </li>
          <li>
            <strong>Different tags per site.</strong> {meta.label} tags do not always match another board’s, so each
            site can carry its own query in the same search.
          </li>
          <li>
            <strong>Duplicates merged.</strong> A file that also exists elsewhere appears once, marked with where else
            it is — and which copy is largest.
          </li>
          <li>
            <strong>Your own key, your own browser.</strong> Credentials are stored locally and sent per request; they
            are never part of a URL.
          </li>
        </ul>
      </section>

      <section className="page-section page-cta">
        <Link className="btn btn-primary" href="/">
          Search {meta.label} now
        </Link>
        <a className="btn btn-secondary" href={`https://${meta.domain}`} target="_blank" rel="noreferrer noopener">
          Visit {meta.domain}
        </a>
      </section>
    </main>
  )
}

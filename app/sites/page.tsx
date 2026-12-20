import type { Metadata } from 'next'
import Link from 'next/link'
import { BOORU_GROUPS, BOORUS, type BooruId } from '@/lib/boorus'
import { SITE_URL, canonical, sitePath } from '@/lib/seo'

export const metadata: Metadata = {
  title: 'Supported sites',
  description:
    'The twelve booru sites All34 searches: Gelbooru, Rule34.xxx, Danbooru, e621, yande.re and more — what each one holds, and which need an API key.',
  alternates: { canonical: canonical('/sites') },
}

const jsonLd = {
  '@context': 'https://schema.org',
  '@type': 'ItemList',
  name: 'Booru sites supported by All34',
  itemListElement: (Object.keys(BOORUS) as BooruId[]).map((id, index) => ({
    '@type': 'ListItem',
    position: index + 1,
    name: BOORUS[id].label,
    url: `${SITE_URL}${sitePath(id)}`,
  })),
}

export default function SitesIndex() {
  return (
    <main className="page">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />

      <nav className="crumbs" aria-label="Breadcrumb">
        <Link href="/">All34</Link>
        <span aria-hidden="true">/</span>
        <span>Supported sites</span>
      </nav>

      <header className="page-head">
        <h1>Twelve sites, one search</h1>
        <p className="page-lede">
          All34 speaks three API dialects, which is what lets one query reach all of these at once. Most need no
          account at all; the two that do are marked. Pick any combination in the app — results interleave, and
          identical files found on more than one site collapse into a single entry.
        </p>
      </header>

      {BOORU_GROUPS.map((group) => (
        <section className="page-section" key={group.label}>
          <h2>{group.label}</h2>
          <div className="site-cards">
            {group.boorus.map((meta) => (
              <Link className="card site-card" href={sitePath(meta.id)} key={meta.id}>
                <span className="card-kicker">{meta.domain}</span>
                <span className="card-title">{meta.label}</span>
                <span className="card-body">{meta.blurb}</span>
                <span className="card-meta">
                  {meta.keysRequired ? 'API key required' : meta.auth === 'none' ? 'No account needed' : 'Key optional'}
                </span>
              </Link>
            ))}
          </div>
        </section>
      ))}

      <section className="page-section">
        <Link className="btn btn-primary" href="/">
          Open the search
        </Link>
      </section>
    </main>
  )
}

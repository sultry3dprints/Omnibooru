import Link from 'next/link'
import { BOORUS, type BooruId } from '@/lib/boorus'
import { sitePath } from '@/lib/seo'

/**
 * The internal links that make the content pages reachable.
 *
 * This is not decoration. A page nothing links to is a page a crawler never
 * finds — a sitemap entry alone is a hint, not a path. These twelve links are
 * what actually get /sites/* indexed, and they pass the home page's authority to
 * them. Rendered on the client app, which is the only page with inbound links.
 */
export default function SiteFooter() {
  return (
    <footer className="sitefoot">
      <span>All34 searches:</span>

      <nav className="sitefoot-sites" aria-label="Supported sites">
        {(Object.keys(BOORUS) as BooruId[]).map((id) => (
          <Link href={sitePath(id)} key={id}>
            {BOORUS[id].label}
          </Link>
        ))}
      </nav>

      <Link href="/sites">All sites</Link>
    </footer>
  )
}

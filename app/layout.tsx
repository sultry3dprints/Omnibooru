import type { Metadata, Viewport } from 'next'
import { SettingsProvider } from '@/lib/settings'
import { SITE_DESCRIPTION, SITE_NAME, SITE_TITLE, SITE_URL, canonical } from '@/lib/seo'
import './globals.css'

export const metadata: Metadata = {
  // Required for absolute URLs. Without it, Open Graph images resolve relative
  // and every crawler and social preview silently gets nothing.
  metadataBase: new URL(SITE_URL),

  title: {
    default: SITE_TITLE,
    // Sub-pages set only their own name; the brand is appended once, here.
    template: `%s — ${SITE_NAME}`,
  },
  description: SITE_DESCRIPTION,
  applicationName: SITE_NAME,

  alternates: { canonical: canonical('/') },

  // Indexable on purpose, but only the pages that describe the tool: the feed
  // itself is noindex (see app/page.tsx) because search results built from other
  // sites' media are thin content, and thin content is what earns a penalty.
  robots: {
    index: true,
    follow: true,
    googleBot: { index: true, follow: true, 'max-image-preview': 'none', 'max-snippet': -1 },
  },

  openGraph: {
    type: 'website',
    siteName: SITE_NAME,
    title: SITE_TITLE,
    description: SITE_DESCRIPTION,
    url: canonical('/'),
    locale: 'en_US',
  },

  twitter: { card: 'summary', title: SITE_TITLE, description: SITE_DESCRIPTION },

  category: 'technology',

  other: {
    // Age labelling, which for an adult-adjacent site is an SEO measure and not
    // merely a legal one: declaring the rating keeps the site correctly
    // classified by SafeSearch and family filters instead of being guessed at,
    // and unlabelled adult content is treated far more harshly than labelled.
    rating: 'adult',
    'RATING-CONTENT': 'RTA-5042-1996-1400-1577-RTA',
  },
}

export const viewport: Viewport = {
  themeColor: '#161826',
  colorScheme: 'dark',
}

/**
 * Structured data. WebSite + SearchAction is the one schema type that earns
 * something visible here — it tells Google the site is a search tool and how to
 * query it, which is exactly the claim the whole SEO strategy rests on.
 */
const jsonLd = {
  '@context': 'https://schema.org',
  '@graph': [
    {
      '@type': 'WebSite',
      '@id': `${SITE_URL}/#website`,
      url: SITE_URL,
      name: SITE_NAME,
      description: SITE_DESCRIPTION,
      inLanguage: 'en',
      potentialAction: {
        '@type': 'SearchAction',
        target: { '@type': 'EntryPoint', urlTemplate: `${SITE_URL}/?q={search_term_string}` },
        'query-input': 'required name=search_term_string',
      },
    },
    {
      '@type': 'WebApplication',
      '@id': `${SITE_URL}/#app`,
      name: SITE_NAME,
      url: SITE_URL,
      applicationCategory: 'BrowserApplication',
      operatingSystem: 'Any',
      description: SITE_DESCRIPTION,
      isAccessibleForFree: true,
      offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
      featureList: [
        'Search twelve booru sites from one query',
        'Merge duplicate posts across sites by MD5',
        'Different tags per site in one search',
        'Tag autocomplete with post counts',
        'Bring your own API keys',
        'Self-hostable',
      ],
    },
  ],
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <head>
        <script
          type="application/ld+json"
          // Static, author-controlled JSON — no user input reaches this.
          dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
        />
      </head>
      <body>
        <SettingsProvider>{children}</SettingsProvider>
      </body>
    </html>
  )
}

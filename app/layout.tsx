import type { Metadata } from 'next'
import { SettingsProvider } from '@/lib/settings'
import './globals.css'

export const metadata: Metadata = {
  title: 'Omnibooru',
  description: 'One search across twelve booru sites, through your own server-side API proxy.',
  robots: { index: false, follow: false },
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <SettingsProvider>{children}</SettingsProvider>
      </body>
    </html>
  )
}

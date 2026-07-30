import type { NextConfig } from 'next'

const nextConfig: NextConfig = {
  reactStrictMode: true,

  // Self-contained server bundle for the Docker image (see DEPLOY.md).
  output: 'standalone',

  images: {
    // The "Optimised" resolution level: next/image resizes and re-encodes files
    // served by /api/media (a local path, hence localPatterns) to WebP.
    localPatterns: [{ pathname: '/api/media/**', search: '' }],
    formats: ['image/webp'],
    minimumCacheTTL: 86_400,

    // Only needed if you switch the grid to next/image with direct booru URLs;
    // the CDNs check Referer, so /api/media is the reliable path.
    remotePatterns: [
      { protocol: 'https', hostname: '**.gelbooru.com' },
      { protocol: 'https', hostname: '**.rule34.xxx' },
      { protocol: 'https', hostname: 'safebooru.org' },
    ],
  },
}

export default nextConfig

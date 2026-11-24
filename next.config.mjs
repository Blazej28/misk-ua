/** @type {import('next').NextConfig} */
const nextConfig = {
  typescript: {
    ignoreBuildErrors: true,
  },
  images: {
    unoptimized: true,
    formats: ['image/webp', 'image/avif'],
  },
  // czcionki z polskimi znakami do generatora umów (czytane z dysku w funkcji)
  outputFileTracingIncludes: {
    '/api/hr/contracts/generate': ['./lib/hr/contracts/fonts/*.ttf'],
  },
  serverExternalPackages: ['xml-crypto', '@xmldom/xmldom'],
}

export default nextConfig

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
  // Przeprowadzka na mojasuperksiegowa.pl: stara domena przekierowuje (301) na nową.
  // /api/* zostaje bez przekierowania, żeby webhooki (Twilio/WhatsApp, KSeF) wpisane
  // na starym adresie dalej działały. Włączane zmienną OLD_DOMAIN_REDIRECT=1,
  // dopiero gdy DNS nowej domeny już działa.
  async redirects() {
    if (process.env.OLD_DOMAIN_REDIRECT !== '1') return []
    return [
      {
        source: '/:path((?!api/).*)',
        has: [{ type: 'host', value: '(?:www\\.)?twojasuperksiegowa\\.pl' }],
        destination: 'https://mojasuperksiegowa.pl/:path',
        statusCode: 301,
      },
    ]
  },
}

export default nextConfig

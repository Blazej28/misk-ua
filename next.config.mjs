/** @type {import('next').NextConfig} */
const nextConfig = {
  // bez nagłówka „X-Powered-By: Next.js” (nie podpowiadamy, na czym działa serwer)
  poweredByHeader: false,
  // Build sprawdza typy TypeScript: błąd typów zatrzymuje wdrożenie (na produkcji zostaje poprzednia wersja)
  typescript: {
    ignoreBuildErrors: false,
  },
  images: {
    unoptimized: true,
    formats: ['image/webp', 'image/avif'],
  },
  // czcionki z polskimi znakami do generatora umów (czytane z dysku w funkcji)
  outputFileTracingIncludes: {
    '/api/hr/contracts/generate': ['./lib/hr/contracts/fonts/*.ttf'],
    '/api/poczta/text-pdf': ['./lib/hr/contracts/fonts/*.ttf'],
    '/api/analiza-plikow/czcionka': ['./lib/hr/contracts/fonts/*.ttf'],
  },
  // Nagłówki bezpieczeństwa dla wszystkich stron i API (CSP bez ograniczania skryptów, żeby nie zablokować aplikacji)
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          { key: 'X-Frame-Options', value: 'SAMEORIGIN' },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'Strict-Transport-Security', value: 'max-age=31536000' },
          { key: 'Permissions-Policy', value: 'camera=(self), microphone=(self), geolocation=(self), payment=()' },
          // okno aplikacji odcięte od okien innych stron (okna logowania banku/Microsoft otwierane przez nas działają dalej)
          { key: 'Cross-Origin-Opener-Policy', value: 'same-origin-allow-popups' },
        ],
      },
      {
        // Strony (bez /api – pliki PDF z /api/files muszą się otwierać w przeglądarce): podstawowa polityka treści
        // bez ograniczania skryptów aplikacji: brak wtyczek (object/embed), brak podmiany adresu bazowego,
        // osadzanie stron tylko w samej aplikacji
        source: '/((?!api/).*)',
        headers: [{ key: 'Content-Security-Policy', value: "object-src 'none'; base-uri 'self'; frame-ancestors 'self'" }],
      },
    ]
  },
  serverExternalPackages: ['xml-crypto', '@xmldom/xmldom', 'imapflow', 'nodemailer'],
  // Przeprowadzka na mojasuperksiegowa.pl: stara domena przekierowuje (301) na nową.
  // /api/* zostaje bez przekierowania, żeby webhooki (WhatsApp, KSeF) wpisane
  // na starym adresie dalej działały. Włączane zmienną OLD_DOMAIN_REDIRECT=1,
  // dopiero gdy DNS nowej domeny już działa.
  async redirects() {
    // Stare polskie adresy stron „Funkcje” -> adresy w języku wersji (7.12.2026); na razie wszystko na jedną stronę (307, bo podstrony wrócą).
    // Parametr ?dla=ksiegowa|klient przechodzi dalej i nadal działa.
    const OLD_FEATURES_REDIRECTS = [
      { source: '/funkcje', destination: '/funktsii', permanent: false },
      { source: '/funkcje/dla-ksiegowych', destination: '/funktsii#oszczednosc', permanent: false },
      { source: '/funkcje/dla-firm', destination: '/funktsii#funktsii', permanent: false },
      { source: '/funkcje/tekst', destination: '/funktsii/tekst', permanent: true },
    ]
    if (process.env.OLD_DOMAIN_REDIRECT !== '1') return OLD_FEATURES_REDIRECTS
    return [
      ...OLD_FEATURES_REDIRECTS,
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

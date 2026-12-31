// Pełna polityka treści, wymuszana od etapu 2+3 (docs/bezpieczenstwo/csp-etapy.md). 'unsafe-inline' w script-src: Next.js wstawia skrypty
// inline przy renderowaniu stron; obce skrypty są dozwolone tylko z wymienionych domen (Vercel Analytics,
// SDK Meta przy podłączaniu WhatsAppa).
const CSP = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline' https://va.vercel-scripts.com https://connect.facebook.net",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https:",
  "font-src 'self' data:",
  // mojasuperksiegowa.pl: na misk.work linki /login, /register, /offline (prefetch, service worker) przekierowują na
  // polską domenę – bez niej raporty connect-src z 15–18.12.2026 (docs/bezpieczenstwo/csp-etapy.md)
  // data: i blob: – „Pobierz PDF” (lib/invoicing/element-pdf.ts) czyta obraz kartki przez fetch(data:…); nie wysyła danych na zewnątrz
  "connect-src 'self' data: blob: https://mojasuperksiegowa.pl https://www.mojasuperksiegowa.pl https://*.supabase.co wss://*.supabase.co https://*.vercel-storage.com https://vitals.vercel-insights.com https://*.facebook.com",
  // supabase.co: podgląd podpisanego protokołu PDF (/api/…/file przekierowuje na podpisany adres pliku);
  // google.com: mapa budowy (components/invoicing/project-map.tsx, maps.google.com przekierowuje na www.google.com)
  "frame-src 'self' blob: https://*.supabase.co https://maps.google.com https://www.google.com https://*.facebook.com",
  "media-src 'self' blob: data:",
  "manifest-src 'self'",
  "worker-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'self'",
  'report-uri /api/security/csp-report',
].join('; ')

// Build do testów e2e w GitHub Actions (MISK_E2E_BUILD=1, ustawia workflow „Testy e2e”): typy sprawdza już wymagany
// check „sprawdzenie” na tym samym commicie, więc build ich nie powtarza, a cache Turbopacka przyspiesza kolejne buildy.
// Na Vercelu (VERCEL=1) nie działa nigdy – build produkcyjny i podglądy zawsze sprawdzają typy, bez cache eksperymentalnego.
const E2E_BUILD = process.env.MISK_E2E_BUILD === '1' && !process.env.VERCEL

// „pnpm build” (.github/scripts/build.mjs) sprawdza typy osobnym procesem zaraz po „next build”. Razem nie mieściły się
// w pamięci maszyny Vercela (out_of_memory 21.12.2026). Samo „next build” dalej sprawdza typy.
const TYPES_AFTER_BUILD = process.env.MISK_TYPES_AFTER_BUILD === '1'

/** @type {import('next').NextConfig} */
const nextConfig = {
  // bez nagłówka „X-Powered-By: Next.js” (nie podpowiadamy, na czym działa serwer)
  poweredByHeader: false,
  // Build sprawdza typy TypeScript: błąd typów zatrzymuje wdrożenie (na produkcji zostaje poprzednia wersja)
  typescript: {
    ignoreBuildErrors: E2E_BUILD || TYPES_AFTER_BUILD,
  },
  ...(E2E_BUILD ? { experimental: { turbopackFileSystemCacheForBuild: true } } : {}),
  images: {
    unoptimized: true,
    formats: ['image/webp', 'image/avif'],
  },
  // czcionki z polskimi znakami do generatora umów (czytane z dysku w funkcji)
  outputFileTracingIncludes: {
    '/api/cron/orzeczenia': ['./db/wiedza/dane/orzeczenia/*.br'],
    '/api/pit-prywatny/urzad': ['./lib/edeklaracje/crd/**/*'],
    '/api/hr/contracts/generate': ['./lib/hr/contracts/fonts/*.ttf'],
    '/api/poczta/text-pdf': ['./lib/hr/contracts/fonts/*.ttf'],
    '/api/invoicing/bank/mt940': ['./lib/hr/contracts/fonts/*.ttf'],
    '/api/analiza-plikow/czcionka': ['./lib/hr/contracts/fonts/*.ttf'],
    '/api/hr/contracts/[id]/pdf': ['./lib/hr/contracts/fonts/*.ttf'],
    '/api/zaloz-firme/dokumenty': ['./lib/hr/contracts/fonts/*.ttf'],
    '/api/firmy-powiazane/dokumenty': ['./lib/hr/contracts/fonts/*.ttf'],
    '/api/potwierdzenia-sald': ['./lib/hr/contracts/fonts/*.ttf'],
    '/api/potwierdzenia-sald/[id]': ['./lib/hr/contracts/fonts/*.ttf'],
    '/api/pisma-do-urzedow/plik': ['./lib/hr/contracts/fonts/*.ttf'],
  },
  // Nagłówki bezpieczeństwa dla wszystkich stron i API
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          { key: 'X-Frame-Options', value: 'SAMEORIGIN' },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'Strict-Transport-Security', value: 'max-age=31536000; includeSubDomains' },
          { key: 'Permissions-Policy', value: 'camera=(self), microphone=(self), geolocation=(self), payment=()' },
          // okno aplikacji odcięte od okien innych stron (okna logowania banku/Microsoft otwierane przez nas działają dalej)
          { key: 'Cross-Origin-Opener-Policy', value: 'same-origin-allow-popups' },
        ],
      },
      {
        // Odpowiedzi API z danymi firm nie zostają w pamięci przeglądarki ani pośredników (wspólny komputer, proxy).
        // Trasa, która ustawia własne Cache-Control (np. publiczny cennik), może je nadpisać.
        source: '/api/:path*',
        headers: [{ key: 'Cache-Control', value: 'private, no-store' }],
      },
      {
        // Strony (bez /api – pliki PDF z /api/files muszą się otwierać w przeglądarce): podstawowa polityka treści
        // bez ograniczania skryptów aplikacji: brak wtyczek (object/embed), brak podmiany adresu bazowego,
        // osadzanie stron tylko w samej aplikacji
        source: '/((?!api/).*)',
        headers: [
          // Etap 2+3: pełna polityka wymuszana. Przeglądarka blokuje obce skrypty, ramki i połączenia, a każde zablokowanie
          // zgłasza do /api/security/csp-report. Etap 4 (nonce zamiast 'unsafe-inline') – docs/bezpieczenstwo/csp-etapy.md.
          { key: 'Content-Security-Policy', value: CSP },
        ],
      },
    ]
  },
  serverExternalPackages: ['xml-crypto', '@xmldom/xmldom', 'imapflow', 'nodemailer', 'saxon-js'],
  // Przeprowadzka na mojasuperksiegowa.pl: stara domena przekierowuje (308, stałe) na nową.
  // /api/* zostaje bez przekierowania, żeby webhooki (WhatsApp, KSeF) wpisane
  // na starym adresie dalej działały. Włączane zmienną OLD_DOMAIN_REDIRECT=1
  // (w produkcji Vercel włączona 18.12.2026 – audyt od zera, R6-EXT-01).
  async redirects() {
    // misk.work to tylko międzynarodowa strona główna (lib/global-site, proxy.ts). Każdy inny adres
    // (logowanie, rejestracja, panel…) prowadzi do polskiej aplikacji pod jej głównym adresem,
    // żeby nikt nie logował się do PL przez misk.work. Pliki strony (_next, images, icons…) zostają.
    // Wyjątek: stałe opisy do wysyłania www.misk.work/dla-biur i /dla-firm (oraz /funkcje…, /polecaj – zasady programu polecającego) działają na misk.work.
    const globalSite = [
      {
        source:
          '/:path((?!(?:_next|images|icons|global|api|en|ru|ua|sk|pl|dla-biur|dla-firm|dla-notariuszy|funkcje|samouczki|polecaj)(?:/|$)|favicon|manifest|robots|sitemap|sw\\.js).+)',
        has: [{ type: 'host', value: '(?:www\\.)?misk\\.work' }],
        destination: 'https://mojasuperksiegowa.pl/:path',
        permanent: false,
      },
    ]
    if (process.env.OLD_DOMAIN_REDIRECT !== '1') return globalSite
    return [
      ...globalSite,
      {
        source: '/:path((?!api/).*)',
        has: [{ type: 'host', value: '(?:www\\.)?twojasuperksiegowa\\.pl' }],
        destination: 'https://mojasuperksiegowa.pl/:path',
        permanent: true,
      },
    ]
  },
}

export default nextConfig

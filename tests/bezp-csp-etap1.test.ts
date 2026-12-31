import { describe, expect, it } from 'vitest'
import nextConfig from '../next.config.mjs'

// CSP wdrażana etapami (docs/bezpieczenstwo/csp-etapy.md). Od etapu 2+3 (23.12.2026) cała polityka jest wymuszana.
describe('nagłówki CSP', () => {
  it('strony mają wymuszoną pełną politykę z raportowaniem zablokowań', async () => {
    const rules = await (
      nextConfig as { headers: () => Promise<{ source: string; headers: { key: string; value: string }[] }[]> }
    ).headers()
    const pages = rules.find(r => r.source === '/((?!api/).*)')!
    const csp = pages.headers.find(h => h.key === 'Content-Security-Policy')!.value
    for (const d of [
      "object-src 'none'",
      "base-uri 'self'",
      "frame-ancestors 'self'",
      "form-action 'self'",
      "script-src 'self'",
      // data: – „Pobierz PDF”; ramki: mapa budowy i podgląd plików z magazynu (Supabase)
      "connect-src 'self' data: blob:",
      "frame-src 'self' blob: https://*.supabase.co https://maps.google.com https://www.google.com",
      "manifest-src 'self'",
      "worker-src 'self'",
      'report-uri /api/security/csp-report',
    ])
      expect(csp).toContain(d)
    // tylko jeden nagłówek CSP – bez drugiej, łagodniejszej polityki w trybie raportu
    expect(pages.headers.some(h => h.key === 'Content-Security-Policy-Report-Only')).toBe(false)
  })
})

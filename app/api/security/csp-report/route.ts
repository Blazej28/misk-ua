import { NextRequest, NextResponse } from 'next/server'
import { ipRateLimited } from '@/lib/security/ip-rate-limit'

export const dynamic = 'force-dynamic'

/**
 * POST /api/security/csp-report — przeglądarka zgłasza zablokowanie przez politykę treści (nagłówek
 * Content-Security-Policy, wymuszany od 23.12.2026). Zapisujemy tylko skrót do logu serwera (bez adresów z parametrami),
 * żeby od razu zobaczyć, gdyby polityka zablokowała coś potrzebnego w aplikacji.
 */
export async function POST(request: NextRequest) {
  if (await ipRateLimited('csp-report', request.headers, 30, 60_000)) return new NextResponse(null, { status: 204 })
  const raw = (await request.text().catch(() => '')).slice(0, 8_000)
  let r: Record<string, unknown> = {}
  try {
    const body = JSON.parse(raw) as Record<string, unknown>
    r = ((body['csp-report'] as Record<string, unknown>) ?? body) || {}
  } catch {
    return new NextResponse(null, { status: 204 })
  }
  const clean = (v: unknown) =>
    String(v ?? '')
      .split('?')[0]
      .slice(0, 200)
  console.warn('[csp-report]', {
    directive: clean(r['violated-directive'] ?? r['effective-directive']),
    blocked: clean(r['blocked-uri']),
    page: clean(r['document-uri']),
  })
  return new NextResponse(null, { status: 204 })
}

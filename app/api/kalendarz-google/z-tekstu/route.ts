import { NextRequest, NextResponse } from 'next/server'
import { jsonError, requireUser } from '@/lib/auth/company-access'
import { ipRateLimited } from '@/lib/security/ip-rate-limit'
import { suggestEventFromText } from '@/lib/gcal/extract'
import { GT } from '@/lib/gcal/texts'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

/** POST /api/kalendarz-google/z-tekstu { subject, from, text } — MiSKa czyta maila i proponuje termin do formularza (nic nie zapisuje). */
export async function POST(request: NextRequest) {
  const g = await requireUser()
  if (g.error) return g.error
  const body = (await request.json().catch(() => ({}))) as { subject?: unknown; from?: unknown; text?: unknown }
  // Odczyt AI na koszt programu: limit na osobę i długość tekstu (przegląd 15.12, G-12)
  const text = typeof body.text === 'string' ? body.text.trim().slice(0, 20_000) : ''
  if (!text) return jsonError(400, GT.fNoDate)
  if (await ipRateLimited(`gcal-text:${g.user.id}`, request.headers, 60, 60 * 60 * 1000))
    return jsonError(429, 'Za dużo zapytań w krótkim czasie. Spróbuj za kilka minut.')
  const s = await suggestEventFromText({
    subject: typeof body.subject === 'string' ? body.subject.slice(0, 500) : null,
    from: typeof body.from === 'string' ? body.from.slice(0, 300) : null,
    text,
  })
  return NextResponse.json({ ok: true, suggestion: s }, { headers: { 'Cache-Control': 'no-store' } })
}

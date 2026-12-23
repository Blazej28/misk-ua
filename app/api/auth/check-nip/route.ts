import { ipRateLimited } from '@/lib/security/ip-rate-limit'
import { TAX_ID_T, hasCompanyCodeLength } from '@/lib/country/ua/ids'
import { NextRequest, NextResponse } from 'next/server'
import { findCompanyByNip, handleSignupNipAttempt, requestMeta } from '@/lib/join-request'

export const dynamic = 'force-dynamic'

/**
 * POST /api/auth/check-nip { nip, name?, email?, phone?, position?, message? }
 * (position / message – „Kim jesteś w tej firmie?” i wiadomość do właściciela, uzupełniają prośbę)
 * Rejestracja: czy firma o tym NIP jest już w systemie. Jeśli tak – zgłoszenie do właściciela
 * i superadmina (kto, e-mail, telefon, IP, urządzenie). Nazwy firmy nie zwracamy.
 */
export async function POST(request: NextRequest) {
  // Trasa dla gości (rejestracja): limit chroni przed zgadywaniem kodów i zasypaniem właściciela zgłoszeniami
  if (await ipRateLimited('check-nip', request.headers, 20, 60 * 60 * 1000)) {
    return NextResponse.json({ success: false, error: 'Забагато запитів. Спробуйте ще раз за годину.' }, { status: 429, headers: { 'Retry-After': '3600' } })
  }
  const body = (await request.json().catch(() => ({}))) as {
    nip?: unknown
    name?: unknown
    email?: unknown
    phone?: unknown
    position?: unknown
    message?: unknown
  }
  const nip = String(body.nip ?? '').replace(/\D/g, '')
  if (!hasCompanyCodeLength(nip)) return NextResponse.json({ success: false, error: TAX_ID_T.format }, { status: 400 })
  const company = await findCompanyByNip(nip)
  if (!company) return NextResponse.json({ success: true, exists: false })
  const str = (v: unknown) => (typeof v === 'string' ? v : null)
  const { notified } = await handleSignupNipAttempt(
    company,
    nip,
    { name: str(body.name), email: str(body.email), phone: str(body.phone), position: str(body.position), message: str(body.message) },
    requestMeta(request),
  ).catch(e => {
    console.error('[check-nip]', (e as Error).message)
    return { notified: false }
  })
  return NextResponse.json({ success: true, exists: true, nip, notified })
}

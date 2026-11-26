import { NextRequest, NextResponse } from 'next/server'
import { findCompanyByNip, handleSignupNipAttempt, requestMeta } from '@/lib/join-request'

export const dynamic = 'force-dynamic'

/**
 * POST /api/auth/check-nip { nip, name?, email?, phone? }
 * Rejestracja: czy firma o tym NIP jest już w systemie. Jeśli tak – zgłoszenie do właściciela
 * i superadmina (kto, e-mail, telefon, IP, urządzenie). Nazwy firmy nie zwracamy.
 */
export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => ({}))) as { nip?: unknown; name?: unknown; email?: unknown; phone?: unknown }
  const nip = String(body.nip ?? '').replace(/\D/g, '')
  if (nip.length !== 10) return NextResponse.json({ success: false, error: 'NIP musi mieć 10 cyfr' }, { status: 400 })
  const company = await findCompanyByNip(nip)
  if (!company) return NextResponse.json({ success: true, exists: false })
  const str = (v: unknown) => (typeof v === 'string' ? v : null)
  const { notified } = await handleSignupNipAttempt(
    company,
    nip,
    { name: str(body.name), email: str(body.email), phone: str(body.phone) },
    requestMeta(request),
  ).catch(e => {
    console.error('[check-nip]', (e as Error).message)
    return { notified: false }
  })
  return NextResponse.json({ success: true, exists: true, nip, notified })
}

import { NextRequest, NextResponse } from 'next/server'
import { requireUser } from '@/lib/auth/company-access'
import { referralSummary, setCreditCompany } from '@/lib/referral-program/server'

export const dynamic = 'force-dynamic'

/**
 * GET /api/referral-program – zakładka „Program polecający” zalogowanej osoby: link, saldo,
 * poziom 1 (nazwy firm) i poziom 2 (tylko rodzaj i kwota – bez nazw, dat i identyfikatorów).
 * Zawsze dla osoby z sesji; nie da się podejrzeć cudzego programu.
 */
export async function GET(request: NextRequest) {
  const u = await requireUser()
  if (u.error) return u.error
  try {
    const s = await referralSummary(u.user.id)
    const origin = new URL(request.url).origin
    return NextResponse.json({ ...s, link: `${origin}/p/${s.code}` }, { headers: { 'Cache-Control': 'no-store' } })
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 })
  }
}

/** PATCH { creditCompanyId } – od faktury której własnej firmy odliczać prowizje. */
export async function PATCH(request: NextRequest) {
  const u = await requireUser()
  if (u.error) return u.error
  const b = await request.json().catch(() => ({}))
  const id = typeof b?.creditCompanyId === 'string' && b.creditCompanyId ? b.creditCompanyId : null
  const err = await setCreditCompany(u.user.id, id)
  if (err) return NextResponse.json({ error: err }, { status: 400 })
  return NextResponse.json({ ok: true })
}

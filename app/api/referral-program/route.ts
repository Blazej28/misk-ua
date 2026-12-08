import { NextRequest, NextResponse } from 'next/server'
import { requireUser } from '@/lib/auth/company-access'
import { referralIdentities, referralSummary } from '@/lib/referral-program/server'

export const dynamic = 'force-dynamic'

/**
 * GET /api/referral-program?as=private|<companyId> – zakładka „Program polecający”: „Polecam jako”
 * (prywatnie albo firma, w której osoba jest Właścicielem / Administratorem), link, saldo,
 * poziom 1 (nazwy firm), poziom 2 i 3 (tylko rodzaj i kwota). Firmę sprawdzamy z listy tożsamości osoby z sesji,
 * więc nie da się podejrzeć programu cudzej firmy.
 */
export async function GET(request: NextRequest) {
  const u = await requireUser()
  if (u.error) return u.error
  try {
    const url = new URL(request.url)
    const identities = await referralIdentities(u.user.id, u.user.name)
    const want = url.searchParams.get('as') || 'private'
    const identity = identities.find(i => i.key === want) ?? identities[0]
    const s = await referralSummary(u.user.id, identity.companyId)
    return NextResponse.json(
      { ...s, as: identity.key, identities: identities.map(i => ({ key: i.key, label: i.label, isCompany: !!i.companyId })), link: `${url.origin}/p/${s.code}` },
      { headers: { 'Cache-Control': 'no-store' } },
    )
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 })
  }
}

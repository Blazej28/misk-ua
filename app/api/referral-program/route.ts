import { formatMiskNumber, miskWaDigits, waShareHref, waShortLink } from '@/lib/whatsapp/guest-core'
import { NextRequest, NextResponse } from 'next/server'
import { requireUser } from '@/lib/auth/company-access'
import { referralIdentities, referralSummary } from '@/lib/referral-program/server'
import { isSuperAdminDemoUser } from '@/lib/demo/all-modules'
import { withReferralSample } from '@/lib/demo/referral-sample'
import { safeErrorStatus, safeErrorText } from '@/lib/security/safe-error'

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
    const own = await referralSummary(u.user.id, identity.companyId)
    // „Testowa księgowa” / „Testowa firma” superadmina: przykładowe polecenia do pokazania
    const s = (await isSuperAdminDemoUser(u.user.id)) ? withReferralSample(own) : own
    const waDigits = miskWaDigits()
    return NextResponse.json(
      {
        ...s,
        as: identity.key,
        identities: identities.map(i => ({ key: i.key, label: i.label, isCompany: !!i.companyId })),
        link: `${url.origin}/p/${s.code}`,
        // Krótki link /wa/KOD do MiSKi na WhatsAppie z kodem polecenia (app/wa/[code], lib/whatsapp/guest-core.ts); null bez numeru MiSKi
        waLink: waDigits ? waShortLink(url.origin, s.code) : null,
        waShare: waDigits ? waShareHref(waShortLink(url.origin, s.code), waDigits) : null,
        waNumber: waDigits ? formatMiskNumber(waDigits) : null,
      },
      { headers: { 'Cache-Control': 'no-store' } },
    )
  } catch (e) {
    return NextResponse.json({ error: safeErrorText(e) }, { status: safeErrorStatus(e) })
  }
}

import { NextResponse } from 'next/server'
import { requireUser } from '@/lib/auth/company-access'
import { officeFeeForUser } from '@/lib/office-commission/office-fee'
import { safeErrorStatus, safeErrorText } from '@/lib/security/safe-error'

export const dynamic = 'force-dynamic'

/**
 * GET /api/office/oplata-misk – karta „Twoja opłata za MiSK” w Panelu księgowej: stawka biura (promocja albo 11%),
 * suma faktur biura dla klientów w tym miesiącu, należna opłata i faktury MiSK za opłatę. Tylko biura, w których
 * zalogowana osoba jest Właścicielem albo Administratorem (inni dostają pustą listę).
 */
export async function GET() {
  const u = await requireUser()
  if (u.error) return u.error
  try {
    return NextResponse.json(
      { offices: await officeFeeForUser(u.user.id) },
      { headers: { 'Cache-Control': 'no-store' } },
    )
  } catch (e) {
    return NextResponse.json({ error: safeErrorText(e) }, { status: safeErrorStatus(e) })
  }
}

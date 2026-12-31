import { NextRequest, NextResponse } from 'next/server'
import { requireServiceAccess } from '@/lib/service-panel/access'
import { missionControlCards } from '@/lib/nimda/mission-control-server'
import { forMiskAdmin, isMiskAdminCard, overallStatus, sortCards } from '@/lib/nimda/mission-control'

export const dynamic = 'force-dynamic'

/**
 * GET → karty Centrum dowodzenia (stan platformy): zadania automatyczne, należności MiSK, błędy, koszty,
 * firmy, onboarding, logowania, wejścia administracji do firm, migracje. Same liczniki – bez danych klientów.
 * Superadmin: wszystkie karty. ?widok=misk albo Administrator MiSK (obsługa programu, z 2FA): tylko karty programu
 * i pieniędzy MiSK z przejściami do ekranów /misk/… (forMiskAdmin). W „Widoku jako” niedostępne.
 */
export async function GET(request: NextRequest) {
  const guard = await requireServiceAccess()
  if (guard.error) return guard.error
  const misk = !guard.superAdmin || request.nextUrl.searchParams.get('widok') === 'misk'
  const all = await missionControlCards(Date.now(), misk ? isMiskAdminCard : undefined)
  const cards = sortCards(misk ? forMiskAdmin(all) : all)
  return NextResponse.json(
    { success: true, generatedAt: new Date().toISOString(), overall: overallStatus(cards), cards },
    { headers: { 'Cache-Control': 'no-store' } },
  )
}

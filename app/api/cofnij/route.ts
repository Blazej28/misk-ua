import { NextRequest, NextResponse } from 'next/server'
import { requireCompanyAccess } from '@/lib/auth/company-access'
import { AL_T } from '@/lib/activity-log/texts'
import { myRecentEntries, undoOps } from '@/lib/activity-log/server'
import { safeErrorStatus, safeErrorText } from '@/lib/security/safe-error'

export const dynamic = 'force-dynamic'

/** Kto naprawdę klika (w „Widoku jako” superadmin – jego własne zmiany, tak jak zapisał je podpis zapisu). */
const actorOf = (a: { user: { id: string }; previewBy?: { id: string } }) => a.previewBy?.id ?? a.user.id

/** GET /api/cofnij?company_id= — moje ostatnie zmiany w tej firmie (do 10, najnowsze pierwsze). */
export async function GET(request: NextRequest) {
  const companyId = request.nextUrl.searchParams.get('company_id')
  const g = await requireCompanyAccess(companyId)
  if (g.error) return g.error
  try {
    const entries = await myRecentEntries(companyId!, actorOf(g.access))
    return NextResponse.json({
      now: new Date().toISOString(),
      entries: entries.map(e => ({
        ops: e.ops,
        at: e.at,
        label: e.label,
        undoable: e.undoable,
        block: e.block,
        page: e.page,
      })),
    })
  } catch (e) {
    return NextResponse.json({ error: safeErrorText(e) }, { status: safeErrorStatus(e) })
  }
}

/**
 * POST /api/cofnij { company_id, ops: string[] } — cofa wskazane operacje (tylko własne).
 * Baza sprawdza, czy nikt inny nie zmienił potem tych rekordów i czy zmianę wolno cofnąć.
 */
export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => ({}))) as { company_id?: string; ops?: unknown }
  // Cofnięcie zmienia dane: osoba z „Tylko podgląd” (np. po odebraniu prawa zapisu) nie cofa
  const g = await requireCompanyAccess(body.company_id, { write: true })
  if (g.error) return g.error
  const ops = Array.isArray(body.ops)
    ? body.ops.filter((x): x is string => typeof x === 'string' && x.length <= 120).slice(0, 200)
    : []
  if (!ops.length) return NextResponse.json({ error: AL_T.noOps }, { status: 400 })
  try {
    const count = await undoOps(body.company_id!, actorOf(g.access), ops)
    return NextResponse.json({ ok: true, count })
  } catch (e) {
    return NextResponse.json({ error: safeErrorText(e) }, { status: 409 })
  }
}

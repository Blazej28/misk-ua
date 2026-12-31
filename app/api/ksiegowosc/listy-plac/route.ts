import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { jsonError, requireCompanyAccess } from '@/lib/auth/company-access'
import { canSeePayrollLists } from '@/lib/hr-split'
import { NO_ACCESS, keepsFullBooks, loadLists } from '@/lib/hr/payroll-view-server'
import { bookPayrollList } from '@/lib/gl/payroll-booking'
import { safeErrorStatus, safeErrorText } from '@/lib/security/safe-error'

export const dynamic = 'force-dynamic'

/**
 * POST /api/ksiegowosc/listy-plac { companyId, listId } – „Zaksięguj” jednym kliknięciem:
 *  - pełna księgowość: dowód PLA w buforze dziennika (Wn 404/Ma 231, potrącenia na 229/225/234, Wn 405/Ma 229),
 *    z tym samym kluczem źródła co propozycje automatyczne (pay:<id>), więc nic się nie dubluje; lista cofnięta i zmieniona zastępuje dowód w buforze
 *    albo dostaje storno i nowy dowód (lib/gl/payroll-booking.ts),
 *  - KPiR / ryczałt: lista płac i tak trafia do księgi sama (koszt w kolumnie wynagrodzeń),
 * a lista dostaje status „Zaksięgowana” (kadrowa widzi, że księgowa ją przyjęła; zmiany po tym blokuje Kadry).
 * Wymaga podglądu list płac i uprawnienia „Podatki, rozliczenia i JPK” (finance).
 */
export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => ({}))) as { companyId?: string; listId?: string }
  const companyId = body.companyId ?? null
  const g = await requireCompanyAccess(companyId, { permission: 'finance', write: true })
  if (g.error) return g.error
  if (!g.access.isSuperAdmin && !canSeePayrollLists(g.access.permissions)) return jsonError(403, NO_ACCESS)
  if (!body.listId) return jsonError(400, 'Brak listy płac')
  try {
    const [list] = await loadLists(companyId!, body.listId)
    if (!list) return jsonError(404, 'Nie znaleziono listy płac')
    if (list.status === 'booked') return jsonError(409, 'Ta lista płac jest już zaksięgowana')
    if (!list.bookable) return jsonError(400, 'Tej listy płac nie da się zaksięgować (brak osób albo zły status)')

    const supabase = createServiceRoleClient()
    let entryId: string | null = null
    let change: string | null = null
    const full = await keepsFullBooks(companyId!)
    if (full) {
      const r = await bookPayrollList(companyId!, list, g.access.user.id)
      if ('error' in r)
        return NextResponse.json({ error: safeErrorText(r.error) }, { status: safeErrorStatus(r.error, 400) })
      entryId = r.entryId
      change = r.change
    }
    const { error } = await supabase
      .from('payroll_lists')
      .update({ status: 'booked', updated_at: new Date().toISOString() })
      .eq('id', list.id)
      .eq('company_id', companyId!)
    if (error)
      return NextResponse.json({ error: safeErrorText(error.message) }, { status: safeErrorStatus(error.message) })
    return NextResponse.json({ ok: true, fullBooks: full, entryId, change })
  } catch (e) {
    return NextResponse.json(
      { error: safeErrorText((e as Error).message) },
      { status: safeErrorStatus((e as Error).message) },
    )
  }
}

import { NextRequest, NextResponse } from 'next/server'
import { guardCompany, dbError } from '@/lib/invoicing/api-guard'
import { loadTarget, markPaidUndoable, parseRef, undoMarkPaid, type MarkPaidUndo } from '@/lib/invoicing/payments'

export const dynamic = 'force-dynamic'

/**
 * POST /api/invoicing/payments/mark — body { source, id, paid }. Szybkie oznaczenie z listy faktur.
 * Odpowiedź zawiera `undo`; odesłanie { source, id, undo } cofa tę zmianę (przycisk „Cofnij”).
 */
export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const ref = parseRef(body.source, body.id)
  if (!ref) return NextResponse.json({ error: 'Brak faktury' }, { status: 400 })
  const t = await loadTarget(ref)
  if (!t) return NextResponse.json({ error: 'Nie znaleziono faktury sprzedaży' }, { status: 404 })
  const g = await guardCompany(t.company_id, 'invoices')
  if (g.error) return g.error
  try {
    if (body.undo && typeof body.undo === 'object') {
      const updated = await undoMarkPaid(ref, body.undo as MarkPaidUndo, g.user.id)
      return NextResponse.json({ ok: true, invoice: updated })
    }
    const { invoice, undo } = await markPaidUndoable(ref, !!body.paid, g.user.id)
    return NextResponse.json({ ok: true, invoice, undo })
  } catch (e) {
    return dbError((e as Error).message)
  }
}

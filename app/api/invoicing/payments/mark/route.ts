import { NextRequest, NextResponse } from 'next/server'
import { guardCompany, dbError } from '@/lib/invoicing/api-guard'
import { loadTarget, markPaid, parseRef } from '@/lib/invoicing/payments'

export const dynamic = 'force-dynamic'

/** POST /api/invoicing/payments/mark — body { source, id, paid }. Szybkie oznaczenie z listy faktur. */
export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const ref = parseRef(body.source, body.id)
  if (!ref) return NextResponse.json({ error: 'Brak faktury' }, { status: 400 })
  const t = await loadTarget(ref)
  if (!t) return NextResponse.json({ error: 'Nie znaleziono faktury sprzedaży' }, { status: 404 })
  const g = await guardCompany(t.company_id, 'invoices')
  if (g.error) return g.error
  try {
    const updated = await markPaid(ref, !!body.paid, g.user.id)
    return NextResponse.json({ ok: true, invoice: updated })
  } catch (e) {
    return dbError((e as Error).message)
  }
}

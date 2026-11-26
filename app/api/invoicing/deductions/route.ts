import { NextRequest, NextResponse } from 'next/server'
import { guardCompany, dbError } from '@/lib/invoicing/api-guard'
import { loadTarget, parseRef } from '@/lib/invoicing/payments'
import { normalizeLines } from '@/lib/invoicing/contract-terms'
import { applyDeductions, deductionState, undoDeductions } from '@/lib/invoicing/contracts'

export const dynamic = 'force-dynamic'

async function target(source: unknown, id: unknown, permission?: 'invoices') {
  const ref = parseRef(source, id)
  if (!ref || ref.source === 'archive') return { error: NextResponse.json({ error: 'Brak faktury' }, { status: 400 }) }
  const t = await loadTarget(ref)
  if (!t) return { error: NextResponse.json({ error: 'Nie znaleziono faktury sprzedaży' }, { status: 404 }) }
  const g = await guardCompany(t.company_id, permission)
  if (g.error) return { error: g.error }
  return { t, user: g.user }
}

/** GET /api/invoicing/deductions?source&id — umowa projektu, potrącenia wg umowy i rozpisanie niedopłaty. */
export async function GET(request: NextRequest) {
  const sp = request.nextUrl.searchParams
  const x = await target(sp.get('source'), sp.get('id'))
  if (x.error) return x.error
  try {
    return NextResponse.json(await deductionState(x.t))
  } catch (e) {
    return dbError((e as Error).message)
  }
}

/** POST /api/invoicing/deductions — body { source, id, lines: [{kind,label,amount,due_date}] } zapisuje rozpisanie. */
export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const x = await target(body.source, body.id, 'invoices')
  if (x.error) return x.error
  if (x.t.status !== 'issued') return NextResponse.json({ error: 'Potrącenia można rozpisać tylko dla wystawionej faktury' }, { status: 409 })
  const lines = normalizeLines(body.lines)
  if (!lines.length) return NextResponse.json({ error: 'Podaj co najmniej jedną kwotę potrącenia' }, { status: 400 })
  try {
    const st = await deductionState(x.t)
    const invoice = await applyDeductions(x.t, lines, st.contract?.id ?? null, x.user.id)
    return NextResponse.json({ ok: true, invoice })
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 400 })
  }
}

/** DELETE /api/invoicing/deductions?source&id — cofa rozpisanie. */
export async function DELETE(request: NextRequest) {
  const sp = request.nextUrl.searchParams
  const x = await target(sp.get('source'), sp.get('id'), 'invoices')
  if (x.error) return x.error
  try {
    const invoice = await undoDeductions(x.t)
    return NextResponse.json({ ok: true, invoice })
  } catch (e) {
    return dbError((e as Error).message)
  }
}

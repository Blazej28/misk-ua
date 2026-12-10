import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { guardCompany, dbError } from '@/lib/invoicing/api-guard'
import { loadTarget, parseRef, paymentSummary, recalcPayments, refColumn } from '@/lib/invoicing/payments'

export const dynamic = 'force-dynamic'

const METHODS = ['transfer', 'cash', 'card', 'compensation', 'other']

/** GET /api/invoicing/payments?source=app|ksef&id=… — wpłaty, kaucja i projekt faktury sprzedaży. */
export async function GET(request: NextRequest) {
  const sp = request.nextUrl.searchParams
  const ref = parseRef(sp.get('source'), sp.get('id'))
  if (!ref) return NextResponse.json({ error: 'Brak faktury' }, { status: 400 })
  const t = await loadTarget(ref)
  if (!t) return NextResponse.json({ error: 'Nie znaleziono faktury sprzedaży' }, { status: 404 })
  const g = await guardCompany(t.company_id)
  if (g.error) return g.error
  const supabase = createServiceRoleClient()
  const [payments, project] = await Promise.all([
    supabase
      .from('sales_invoice_payments')
      .select('id, amount, payment_date, method, kind, note, offset_doc, source, created_at')
      .eq(refColumn(ref.source), ref.id)
      .order('payment_date')
      .order('created_at'),
    t.project_id
      ? supabase.from('projects').select('id, name, retention_due_date, end_date').eq('id', t.project_id).maybeSingle()
      : Promise.resolve({ data: null, error: null }),
  ])
  if (payments.error) return dbError(payments.error.message)
  return NextResponse.json({
    invoice: t,
    summary: paymentSummary(t),
    payments: payments.data ?? [],
    project: project.data ?? null,
  })
}

/** POST /api/invoicing/payments — body { source, id, amount, payment_date, method, kind, note, offset_doc }. */
export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const ref = parseRef(body.source, body.id)
  if (!ref) return NextResponse.json({ error: 'Brak faktury' }, { status: 400 })
  const t = await loadTarget(ref)
  if (!t) return NextResponse.json({ error: 'Nie znaleziono faktury sprzedaży' }, { status: 404 })
  const g = await guardCompany(t.company_id, 'invoices')
  if (g.error) return g.error
  if (t.status !== 'issued') return NextResponse.json({ error: 'Wpłaty można dodawać tylko do wystawionej faktury' }, { status: 409 })
  const amount = Math.round(Number(String(body.amount ?? '').replace(',', '.')) * 100) / 100
  if (!Number.isFinite(amount) || amount === 0) return NextResponse.json({ error: 'Podaj kwotę wpłaty' }, { status: 400 })
  const date = typeof body.payment_date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.payment_date) ? body.payment_date : null
  if (!date) return NextResponse.json({ error: 'Podaj datę wpłaty' }, { status: 400 })
  const method = METHODS.includes(String(body.method)) ? String(body.method) : 'transfer'
  const kind = body.kind === 'retention_release' ? 'retention_release' : 'payment'
  const supabase = createServiceRoleClient()
  const { error } = await supabase.from('sales_invoice_payments').insert({
    company_id: t.company_id,
    [refColumn(ref.source)]: ref.id,
    amount,
    payment_date: date,
    method,
    kind,
    note: typeof body.note === 'string' && body.note.trim() ? body.note.trim().slice(0, 500) : null,
    // Kompensata: faktura przeciwstawna / nota kompensacyjna
    offset_doc: method === 'compensation' && typeof body.offset_doc === 'string' && body.offset_doc.trim() ? body.offset_doc.trim().slice(0, 200) : null,
    source: 'manual',
    created_by: g.user.id,
  })
  if (error) return dbError(error.message)
  const updated = await recalcPayments(ref)
  return NextResponse.json({ ok: true, invoice: updated })
}

import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { guardCompany, dbError } from '@/lib/invoicing/api-guard'
import { loadTarget, parseRef, paymentSummary, recalcPayments, refColumn } from '@/lib/invoicing/payments'
import { parseRequestKey } from '@/lib/http/request-key'

export const dynamic = 'force-dynamic'

const METHODS = ['transfer', 'cash', 'card', 'compensation', 'other']

/** GET /api/invoicing/payments?source=app|ksef&id=… — wpłaty, kaucja i projekt faktury sprzedaży. */
export async function GET(request: NextRequest) {
  const sp = request.nextUrl.searchParams
  const ref = parseRef(sp.get('source'), sp.get('id'))
  if (!ref) return apiError(400, 'invoice_missing')
  const t = await loadTarget(ref)
  if (!t) return apiError(404, 'sales_invoice_not_found')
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

/**
 * POST /api/invoicing/payments — body { source, id, amount, payment_date, method, kind, note, offset_doc, request_key }.
 * Wpłata większa niż reszta do zapłaty: 409 needs_confirm, zapis dopiero z confirm: true.
 */
export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const ref = parseRef(body.source, body.id)
  if (!ref) return apiError(400, 'invoice_missing')
  const t = await loadTarget(ref)
  if (!t) return apiError(404, 'sales_invoice_not_found')
  const g = await guardCompany(t.company_id, 'invoices', undefined, undefined, true)
  if (g.error) return g.error
  if (t.status !== 'issued')
    return NextResponse.json({ error: 'Wpłaty można dodawać tylko do wystawionej faktury' }, { status: 409 })
  const amount = Math.round(Number(String(body.amount ?? '').replace(',', '.')) * 100) / 100
  if (!Number.isFinite(amount) || amount === 0)
    return NextResponse.json({ error: 'Podaj kwotę wpłaty' }, { status: 400 })
  const date =
    typeof body.payment_date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.payment_date) ? body.payment_date : null
  if (!date) return NextResponse.json({ error: 'Podaj datę wpłaty' }, { status: 400 })
  const method = METHODS.includes(String(body.method)) ? String(body.method) : 'transfer'
  const kind = body.kind === 'retention_release' ? 'retention_release' : 'payment'
  const supabase = createServiceRoleClient()
  const key = parseRequestKey(body.request_key)
  const row = {
    amount,
    payment_date: date,
    method,
    kind,
    note: typeof body.note === 'string' && body.note.trim() ? body.note.trim().slice(0, 500) : null,
    // Kompensata: faktura przeciwstawna / nota kompensacyjna
    offset_doc:
      method === 'compensation' && typeof body.offset_doc === 'string' && body.offset_doc.trim()
        ? body.offset_doc.trim().slice(0, 200)
        : null,
    created_by: g.user.id,
    request_key: key,
  }
  // Reszta do zapłaty i zapis pod jedną blokadą faktury; ta sama próba (request_key) zapisuje się raz
  const { data: added, error } = await supabase.rpc('misk_add_manual_payment', {
    p_source: ref.source,
    p_id: ref.id,
    p_company: t.company_id,
    p_currency: t.currency,
    p_row: row,
    p_confirm: body.confirm === true,
  })
  if (error?.code === 'MSK01') return NextResponse.json({ error: error.message, needs_confirm: true }, { status: 409 })
  if (error) return dbError(error.message)
  const updated = await recalcPayments(ref)
  return NextResponse.json({ ok: true, invoice: updated, ...(added === false ? { repeated: true } : {}) })
}

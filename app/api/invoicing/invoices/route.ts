import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { guardCompany, dbError } from '@/lib/invoicing/api-guard'
import { buildInvoice, issueInvoice, saveItems, type InvoiceInput } from '@/lib/invoicing/invoice-service'

export const dynamic = 'force-dynamic'

/** GET /api/invoicing/invoices?company_id=…&q=…&status=…&ksef=…&from=…&to=… — faktury wystawione w aplikacji. */
export async function GET(request: NextRequest) {
  const sp = request.nextUrl.searchParams
  const companyId = sp.get('company_id')
  const g = await guardCompany(companyId)
  if (g.error) return g.error
  const supabase = createServiceRoleClient()
  let q = supabase
    .from('sales_invoices')
    .select(
      'id, kind, status, number, issue_date, sale_date, due_date, buyer_name, buyer_nip, buyer_tax_id, currency, net_total, vat_total, gross_total, payment_status, paid_amount, ksef_status, ksef_number, ksef_error, corrected_invoice_id, created_at',
    )
    .eq('company_id', companyId!)
    .order('issue_date', { ascending: false })
    .order('created_at', { ascending: false })
    .limit(500)
  const status = sp.get('status')
  if (status && status !== 'all') q = q.eq('status', status)
  const ksef = sp.get('ksef')
  if (ksef && ksef !== 'all') q = q.eq('ksef_status', ksef)
  const from = sp.get('from')
  if (from) q = q.gte('issue_date', from)
  const to = sp.get('to')
  if (to) q = q.lte('issue_date', to)
  const text = sp.get('q')?.trim()
  if (text) {
    const safe = text.replace(/[%,()]/g, ' ')
    q = q.or(`number.ilike.%${safe}%,buyer_name.ilike.%${safe}%,buyer_nip.ilike.%${safe}%,ksef_number.ilike.%${safe}%`)
  }
  const { data, error } = await q
  if (error) return dbError(error.message)
  return NextResponse.json({ invoices: data ?? [] })
}

/**
 * POST /api/invoicing/invoices — nowa faktura.
 * body: InvoiceInput + { issue: boolean } (issue=true: od razu wystaw i nadaj numer).
 */
export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => ({}))) as InvoiceInput & { issue?: boolean }
  const g = await guardCompany(body.company_id)
  if (g.error) return g.error

  const built = buildInvoice(body, !!body.issue)
  if ('errors' in built) return NextResponse.json({ error: built.errors[0], errors: built.errors }, { status: 400 })

  const supabase = createServiceRoleClient()
  if (built.row.corrected_invoice_id) {
    const { data: orig } = await supabase
      .from('sales_invoices')
      .select('id, company_id, number, issue_date, ksef_number, status')
      .eq('id', built.row.corrected_invoice_id as string)
      .maybeSingle()
    if (!orig || orig.company_id !== body.company_id) {
      return NextResponse.json({ error: 'Nie znaleziono faktury korygowanej' }, { status: 400 })
    }
    if (orig.status !== 'issued') return NextResponse.json({ error: 'Korygować można tylko wystawioną fakturę' }, { status: 400 })
    built.row.corrected_number = orig.number
    built.row.corrected_issue_date = orig.issue_date
    built.row.corrected_ksef_number = orig.ksef_number
  }

  const { data, error } = await supabase
    .from('sales_invoices')
    .insert({ ...built.row, status: 'draft', created_by: g.user.id })
    .select('id')
    .single()
  if (error) return dbError(error.message)
  const itemsErr = await saveItems(data.id, built.items)
  if (itemsErr) {
    await supabase.from('sales_invoices').delete().eq('id', data.id)
    return dbError(itemsErr)
  }
  if (body.issue) {
    const r = await issueInvoice(data.id)
    if ('error' in r) return NextResponse.json({ id: data.id, error: `Zapisano szkic, ale nie wystawiono: ${r.error}` }, { status: 409 })
    return NextResponse.json({ id: data.id, number: r.number })
  }
  return NextResponse.json({ id: data.id })
}

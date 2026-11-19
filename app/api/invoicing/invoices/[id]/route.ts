import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { guardCompany, dbError } from '@/lib/invoicing/api-guard'
import {
  buildInvoice,
  issueInvoice,
  saveItems,
  LOCKED_KSEF_STATUSES,
  type InvoiceInput,
} from '@/lib/invoicing/invoice-service'
import { loadInvoice } from './shared'
import { ksefVerificationUrl } from '@/lib/ksef/send-invoices'
import { sha256b64 } from '@/lib/invoicing/invoice-xml'

export const dynamic = 'force-dynamic'

/** GET /api/invoicing/invoices/[id] — faktura z pozycjami, korektami i fakturą korygowaną. */
export async function GET(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const inv = await loadInvoice(id)
  if (!inv) return NextResponse.json({ error: 'Nie znaleziono faktury' }, { status: 404 })
  const g = await guardCompany(inv.company_id)
  if (g.error) return g.error
  const supabase = createServiceRoleClient()
  const [items, corrections] = await Promise.all([
    supabase.from('sales_invoice_items').select('*').eq('invoice_id', id).order('is_before').order('position'),
    supabase
      .from('sales_invoices')
      .select('id, number, issue_date, status, gross_total, ksef_status')
      .eq('corrected_invoice_id', id)
      .order('created_at'),
  ])
  const { xml_content, ksef_upo, ...rest } = inv
  const seller = (inv.seller ?? {}) as { nip?: string }
  const qr =
    inv.ksef_status === 'accepted' && inv.ksef_number && xml_content && seller.nip
      ? ksefVerificationUrl(seller.nip, String(inv.issue_date), (inv.xml_hash as string) || sha256b64(String(xml_content)))
      : null
  return NextResponse.json({
    invoice: { ...rest, has_xml: !!xml_content, has_upo: !!ksef_upo, ksef_qr_url: qr },
    items: items.data ?? [],
    corrections: corrections.data ?? [],
  })
}

/** PUT /api/invoicing/invoices/[id] — zapis zmian (body jak przy POST, + issue). */
export async function PUT(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const inv = await loadInvoice(id)
  if (!inv) return NextResponse.json({ error: 'Nie znaleziono faktury' }, { status: 404 })
  const g = await guardCompany(inv.company_id)
  if (g.error) return g.error
  if (inv.status === 'cancelled') return NextResponse.json({ error: 'Faktura jest anulowana' }, { status: 409 })
  if (LOCKED_KSEF_STATUSES.includes(inv.ksef_status)) {
    return NextResponse.json(
      { error: 'Faktura jest już w KSeF albo w trakcie wysyłki. Zmiany wprowadza się fakturą korygującą.' },
      { status: 409 },
    )
  }

  const body = (await request.json().catch(() => ({}))) as InvoiceInput & { issue?: boolean }
  const forIssue = !!body.issue || inv.status === 'issued'
  const built = buildInvoice(
    { ...body, company_id: inv.company_id, kind: inv.kind as InvoiceInput['kind'], corrected_invoice_id: inv.corrected_invoice_id as string | null },
    forIssue,
  )
  if ('errors' in built) return NextResponse.json({ error: built.errors[0], errors: built.errors }, { status: 400 })

  // Numer już nadany zostaje; zmiana daty nie przenumerowuje faktury.
  const supabase = createServiceRoleClient()
  const { error } = await supabase
    .from('sales_invoices')
    .update({
      ...built.row,
      // XML i błąd wysyłki tracą ważność po zmianie danych
      xml_content: null,
      xml_hash: null,
      ksef_error: null,
      ksef_status: inv.ksef_status === 'rejected' || inv.ksef_status === 'error' ? 'not_sent' : inv.ksef_status,
    })
    .eq('id', id)
  if (error) return dbError(error.message)
  const itemsErr = await saveItems(id, built.items)
  if (itemsErr) return dbError(itemsErr)

  if (forIssue) {
    const r = await issueInvoice(id)
    if ('error' in r) return NextResponse.json({ id, error: r.error }, { status: 409 })
    return NextResponse.json({ id, number: r.number })
  }
  return NextResponse.json({ id })
}

/** DELETE /api/invoicing/invoices/[id] — usuwa szkic (wystawioną fakturę można tylko anulować). */
export async function DELETE(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const inv = await loadInvoice(id)
  if (!inv) return NextResponse.json({ error: 'Nie znaleziono faktury' }, { status: 404 })
  const g = await guardCompany(inv.company_id)
  if (g.error) return g.error
  if (inv.status !== 'draft') {
    return NextResponse.json({ error: 'Usunąć można tylko szkic. Wystawioną fakturę anuluj.' }, { status: 409 })
  }
  const supabase = createServiceRoleClient()
  const { error } = await supabase.from('sales_invoices').delete().eq('id', id)
  if (error) return dbError(error.message)
  return NextResponse.json({ ok: true })
}

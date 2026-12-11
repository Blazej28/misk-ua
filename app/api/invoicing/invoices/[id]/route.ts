import { NextRequest, NextResponse, after } from 'next/server'
import { checkCompanyIfClosed } from '@/lib/closing/check'
import { applyInvoiceProject } from '@/lib/invoicing/projects'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { guardCompany, dbError } from '@/lib/invoicing/api-guard'
import {
  buildInvoice,
  draftSellerPreview,
  issueInvoice,
  resolveAdvances,
  saveItems,
  LOCKED_KSEF_STATUSES,
  type InvoiceInput,
} from '@/lib/invoicing/invoice-service'
import { loadInvoice } from './shared'
import { prepareInvoiceInput, requestClassificationConfirm } from '@/lib/invoicing/classification-server'
import { logoForInvoice } from '@/lib/invoicing/print-snapshot'
import { withAuthorNames } from '@/lib/invoicing/authorship'
import { ksefVerificationUrl } from '@/lib/ksef/send-invoices'
import { sha256b64 } from '@/lib/invoicing/invoice-xml'
import { appBaseUrl, ensureShareToken } from '@/lib/invoicing/invoice-email'
import { paymentPageUrl, showPaymentLink, type PaymentInvoice } from '@/lib/invoicing/payment-link'

export const dynamic = 'force-dynamic'

/** GET /api/invoicing/invoices/[id] — faktura z pozycjami, korektami i fakturą korygowaną. */
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const inv = await loadInvoice(id)
  if (!inv) return NextResponse.json({ error: 'Nie znaleziono faktury' }, { status: 404 })
  const g = await guardCompany(inv.company_id)
  if (g.error) return g.error
  const supabase = createServiceRoleClient()
  const [items, corrections, logo] = await Promise.all([
    supabase.from('sales_invoice_items').select('*').eq('invoice_id', id).order('is_before').order('position'),
    supabase
      .from('sales_invoices')
      .select('id, number, issue_date, status, gross_total, ksef_status')
      .eq('corrected_invoice_id', id)
      .order('created_at'),
    // Logo zapisane przy wystawieniu (albo bieżące dla szkicu i starych faktur)
    logoForInvoice(inv),
  ])
  const { xml_content, ksef_upo, ...rest } = inv
  // Szkic: sprzedawca i rachunek z bieżącej firmy od razu na podglądzie (zamiast „dane pojawią się po wystawieniu”)
  const draftSeller = inv.status === 'draft' ? await draftSellerPreview(inv).catch(() => null) : null
  const [authors] = await withAuthorNames([{ created_by: inv.created_by as string | null, issued_by: (inv.issued_by as string | null | undefined) ?? null }])
  const seller = (inv.seller ?? {}) as { nip?: string }
  const qr =
    inv.ksef_status === 'accepted' && inv.ksef_number && xml_content && seller.nip
      ? ksefVerificationUrl(seller.nip, String(inv.issue_date), (inv.xml_hash as string) || sha256b64(String(xml_content)))
      : null
  // Link „Zapłać” na fakturze (zaznaczony przy wystawianiu): strona płatności z danymi do przelewu i kodem QR
  let paymentUrl: string | null = null
  if (showPaymentLink(inv as PaymentInvoice)) {
    const token = (inv.share_token as string | null) || (await ensureShareToken(id))
    if (token) paymentUrl = paymentPageUrl(appBaseUrl(request.nextUrl.origin), token)
  }
  return NextResponse.json({
    invoice: {
      ...rest,
      created_by_name: authors.created_by_name,
      created_by_phone: inv.created_via === 'whatsapp' ? authors.created_by_phone : null,
      issued_by_name: authors.issued_by_name,
      has_xml: !!xml_content,
      has_upo: !!ksef_upo,
      ksef_qr_url: qr,
      payment_url: paymentUrl,
      seller_logo: logo,
      ...(draftSeller ? { seller: draftSeller.seller, bank_account: draftSeller.bank_account } : {}),
    },
    items: items.data ?? [],
    corrections: corrections.data ?? [],
  })
}

/** PUT /api/invoicing/invoices/[id] — zapis zmian (body jak przy POST, + issue). */
export async function PUT(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const inv = await loadInvoice(id)
  if (!inv) return NextResponse.json({ error: 'Nie znaleziono faktury' }, { status: 404 })
  const g = await guardCompany(inv.company_id, 'invoices')
  if (g.error) return g.error
  after(() => checkCompanyIfClosed(inv.company_id))
  if (inv.status === 'cancelled') return NextResponse.json({ error: 'Faktura jest anulowana' }, { status: 409 })
  if (LOCKED_KSEF_STATUSES.includes(inv.ksef_status)) {
    return NextResponse.json(
      { error: 'Faktura jest już w KSeF albo w trakcie wysyłki. Zmiany wprowadza się fakturą korygującą.' },
      { status: 409 },
    )
  }

  const raw = (await request.json().catch(() => ({}))) as InvoiceInput & { issue?: boolean; classification_confirm?: boolean; classification_request?: boolean }
  // Rodzaj pozycji z cennika, kurs korekty z faktury pierwotnej, potwierdzenie klasyfikacji (sprzedaż zagraniczna)
  const prepared = await prepareInvoiceInput(
    { ...raw, company_id: inv.company_id, kind: (raw.kind ?? inv.kind) as InvoiceInput['kind'], corrected_invoice_id: inv.corrected_invoice_id as string | null },
    { stored: inv, userId: g.user.id, confirm: !!raw.classification_confirm },
  )
  const body = Object.assign(prepared.input, { issue: raw.issue }) as InvoiceInput & { issue?: boolean }
  const forIssue = !!body.issue || inv.status === 'issued'
  // Rodzaj można zmienić tylko w szkicu (i nigdy z/na korektę)
  const kind = (
    inv.status === 'draft' && inv.kind !== 'KOR' && ['VAT', 'ZAL', 'ROZ', 'PRO'].includes(String(body.kind)) ? body.kind : inv.kind
  ) as InvoiceInput['kind']
  let advanceRefs: InvoiceInput['advance_refs'] = undefined
  if (kind === 'ROZ') {
    const refs = await resolveAdvances(inv.company_id, body.advance_invoice_ids)
    if ('error' in refs) return NextResponse.json({ error: refs.error }, { status: 400 })
    advanceRefs = refs
  }
  const built = buildInvoice(
    {
      ...body,
      company_id: inv.company_id,
      kind,
      corrected_invoice_id: inv.corrected_invoice_id as string | null,
      advance_refs: advanceRefs,
    },
    forIssue,
  )
  if ('errors' in built) return NextResponse.json({ error: built.errors[0], errors: built.errors }, { status: 400 })

  // Numer już nadany zostaje; zmiana daty nie przenumerowuje faktury.
  const supabase = createServiceRoleClient()
  const { error } = await supabase
    .from('sales_invoices')
    .update({
      ...built.row,
      ...(prepared.confirmPatch ?? {}),
      // XML i błąd wysyłki tracą ważność po zmianie danych
      xml_content: null,
      xml_hash: null,
      ksef_error: null,
      ksef_status: inv.ksef_status === 'rejected' || inv.ksef_status === 'error' ? 'not_sent' : inv.ksef_status,
      // Zaakceptowana albo odrzucona faktura po zmianie danych wymaga nowej akceptacji przed KSeF
      ...(inv.approval_status === 'approved' || inv.approval_status === 'rejected' ? { approval_status: null, approval_step: null, approval_path_id: null } : {}),
    })
    .eq('id', id)
  if (error) return dbError(error.message)
  const itemsErr = await saveItems(id, built.items)
  if (itemsErr) return dbError(itemsErr)
  try {
    await applyInvoiceProject(id, inv.company_id, (body as { project_id?: unknown }).project_id)
  } catch (e) {
    return dbError((e as Error).message)
  }

  if (forIssue) {
    const r = await issueInvoice(id, g.user.id)
    if ('error' in r) return NextResponse.json({ id, error: r.error }, { status: 409 })
    return NextResponse.json({ id, number: r.number })
  }
  if (raw.classification_request) await requestClassificationConfirm(id, body, g.user.id).catch(() => {})
  return NextResponse.json({ id })
}

/** DELETE /api/invoicing/invoices/[id] — usuwa szkic (wystawioną fakturę można tylko anulować). */
export async function DELETE(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const inv = await loadInvoice(id)
  if (!inv) return NextResponse.json({ error: 'Nie znaleziono faktury' }, { status: 404 })
  const g = await guardCompany(inv.company_id, 'invoices')
  if (g.error) return g.error
  after(() => checkCompanyIfClosed(inv.company_id))
  // Usunąć można szkic i fakturę, która nie trafiła do KSeF. Faktury w KSeF (lub w trakcie wysyłki)
  // zmienia się tylko korektą.
  if (inv.status !== 'draft' && LOCKED_KSEF_STATUSES.includes(inv.ksef_status)) {
    return NextResponse.json(
      { error: 'Faktura jest już w KSeF (lub w trakcie wysyłki) i nie można jej usunąć. Wystaw korektę.' },
      { status: 409 },
    )
  }
  const supabase = createServiceRoleClient()
  const { count } = await supabase
    .from('sales_invoices')
    .select('id', { count: 'exact', head: true })
    .eq('corrected_invoice_id', id)
  if (count) {
    return NextResponse.json({ error: 'Do tej faktury jest wystawiona korekta. Najpierw usuń korektę.' }, { status: 409 })
  }
  // Wystawiona faktura (poza KSeF) dostarczona nabywcy w MiSK: najpierw wycofanie z jego Zakupów
  if (inv.status !== 'draft') {
    const { withdrawSalesInvoiceQuietly } = await import('@/lib/invoicing/misk-delivery')
    await withdrawSalesInvoiceQuietly(id, inv.number as string | null)
  }
  const { error } = await supabase.from('sales_invoices').delete().eq('id', id)
  if (error) return dbError(error.message)

  // Jeśli to był ostatni numer w serii, zwalniamy go, żeby następna faktura dostała ten sam numer
  if (inv.number && inv.number_seq && inv.number_period) {
    const series = (inv.number_series as string | null) ?? (inv.kind === 'KOR' ? 'KOR' : inv.kind === 'PRO' ? 'PRO' : 'VAT')
    await supabase
      .from('invoice_counters')
      .update({ last_number: Number(inv.number_seq) - 1, updated_at: new Date().toISOString() })
      .eq('company_id', inv.company_id)
      .eq('series', series)
      .eq('period', String(inv.number_period))
      .eq('last_number', Number(inv.number_seq))
  }
  return NextResponse.json({ ok: true })
}

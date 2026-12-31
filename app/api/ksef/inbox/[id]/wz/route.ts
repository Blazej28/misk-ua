import { canAccessCompany } from '@/lib/auth/company-access'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { getRequestUser } from '@/lib/session'
import { sameSupplier, wzKey } from '@/lib/purchases/wz-core'
import {
  applyWzToInvoice,
  approveInvoiceWz,
  checkInvoiceWz,
  invoiceWzNumbers,
  suggestionsForInvoice,
} from '@/lib/purchases/wz-server'
import { WZ_T } from '@/lib/purchases/wz-texts'
import { safeErrorText } from '@/lib/security/safe-error'

export const dynamic = 'force-dynamic'

type Ctx = { params: Promise<{ id: string }> }

async function load(ctx: Ctx, write: boolean) {
  const user = await getRequestUser()
  if (!user) return { error: NextResponse.json({ error: WZ_T.errLogin }, { status: 401 }) }
  const { id } = await ctx.params
  const supabase = createServiceRoleClient()
  const { data: invoice } = await supabase
    .from('ksef_imported_invoices')
    .select(
      'id, company_id, subject_type, seller_nip, seller_name, issue_date, net_amount, gross_amount, xml_content, notes, wz_numbers, wz_applied_at, project_id, cost_split, wz_check, wz_status, wz_approved_at',
    )
    .eq('id', id)
    .maybeSingle()
  if (!invoice || invoice.subject_type !== 'Subject2')
    return { error: NextResponse.json({ error: WZ_T.errNoInvoice }, { status: 404 }) }
  const ok = write
    ? await canAccessCompany(user, invoice.company_id, { permission: 'documents', module: 'wz_received', write: true })
    : await canAccessCompany(user, invoice.company_id, { view: 'accounting', module: 'wz_received' })
  // Moduł „WZ otrzymane” (Dostępy firmy: Brak / Tylko podgląd) – audyt C1-05
  if (!ok) return { error: NextResponse.json({ error: WZ_T.errAccess }, { status: 403 }) }
  return { supabase, invoice, user }
}

/** GET — numery WZ odczytane z faktury i WZ powiązane z fakturą (z pozycjami i projektami). */
export async function GET(_req: NextRequest, ctx: Ctx) {
  const r = await load(ctx, false)
  if (r.error) return r.error
  const { supabase, invoice } = r
  const numbers = invoiceWzNumbers(invoice)
  const { data: notes, error } = await supabase
    .from('received_delivery_notes')
    .select(
      'id, number, issue_date, supplier_name, lines:received_delivery_note_lines(line_no, name, quantity, unit, unit_price, net_amount, project:projects(id, name))',
    )
    .eq('invoice_id', invoice.id)
    .order('issue_date')
  if (error)
    return NextResponse.json({
      numbers,
      notes: [],
      applied_at: null,
      missing: [],
      suggestions: [],
      check: null,
      status: null,
    })
  const linkedKeys = new Set((notes ?? []).map(n => wzKey(n.number as string)))
  const missing = numbers.filter(n => !linkedKeys.has(wzKey(n)))
  // Faktura bez numerów WZ (albo z numerami, których nie ma w aplikacji): propozycje po dostawcy, towarach, dacie i wartości
  const suggestions =
    !numbers.length || missing.length ? await suggestionsForInvoice(invoice as never).catch(() => []) : []
  let check = invoice.wz_check ?? null
  if ((notes ?? []).length && !check) check = await checkInvoiceWz(invoice.id).catch(() => null)
  return NextResponse.json(
    {
      numbers,
      // Numery z faktury, których WZ nie ma jeszcze w aplikacji
      missing,
      notes: notes ?? [],
      applied_at: invoice.wz_applied_at ?? null,
      suggestions,
      check,
      status: (notes ?? []).length ? (invoice.wz_status ?? 'proposed') : null,
      approved_at: invoice.wz_approved_at ?? null,
    },
    { headers: { 'Cache-Control': 'no-store' } },
  )
}

/**
 * POST — body { action: 'apply' } przenosi projekty z powiązanych WZ (nadpisuje opis faktury),
 *        body { action: 'link', number } albo { action: 'link', noteIds } wiąże z fakturą WZ (po numerze albo z propozycji),
 *        body { action: 'recheck' } porównuje fakturę z WZ od nowa,
 *        body { action: 'approve' } zatwierdza rozliczenie WZ ↔ faktura (księgowa).
 */
export async function POST(request: NextRequest, ctx: Ctx) {
  const r = await load(ctx, true)
  if (r.error) return r.error
  const { supabase, invoice, user } = r
  const body = (await request.json().catch(() => ({}))) as { action?: string; number?: string; noteIds?: unknown }
  if (body.action === 'link') {
    // Po numerze WZ albo po id z propozycji (noteIds)
    let toLink: { id: string; invoice_id: string | null }[] = []
    if (Array.isArray(body.noteIds) && body.noteIds.length) {
      const ids = body.noteIds.filter((x): x is string => typeof x === 'string').slice(0, 50)
      const { data: found } = await supabase
        .from('received_delivery_notes')
        .select('id, supplier_nip, invoice_id')
        .eq('company_id', invoice.company_id)
        .in('id', ids)
      toLink = (found ?? []).filter(n =>
        sameSupplier(n.supplier_nip as string | null, invoice.seller_nip as string | null),
      ) as typeof toLink
      if (!toLink.length) return NextResponse.json({ error: WZ_T.errNotFound }, { status: 404 })
    } else {
      const key = wzKey(body.number ?? '')
      if (!key) return NextResponse.json({ error: WZ_T.errNumber }, { status: 400 })
      const { data: found } = await supabase
        .from('received_delivery_notes')
        .select('id, supplier_nip, invoice_id')
        .eq('company_id', invoice.company_id)
        .eq('number_key', key)
      const note =
        (found ?? []).find(n => sameSupplier(n.supplier_nip as string | null, invoice.seller_nip as string | null)) ??
        null
      if (!note) return NextResponse.json({ error: WZ_T.errWzNotFound(body.number ?? '') }, { status: 404 })
      toLink = [note as { id: string; invoice_id: string | null }]
    }
    if (toLink.some(n => n.invoice_id && n.invoice_id !== invoice.id))
      return NextResponse.json({ error: WZ_T.errWzOtherInvoice }, { status: 409 })
    const now = new Date().toISOString()
    const { error } = await supabase
      .from('received_delivery_notes')
      .update({ invoice_id: invoice.id, matched_at: now, updated_at: now })
      .in(
        'id',
        toLink.map(n => n.id),
      )
    if (error) return NextResponse.json({ error: safeErrorText(error?.message) }, { status: 400 })
    // Faktura jeszcze bez opisu: projekty z WZ przechodzą na nią od razu
    if (!invoice.project_id && !invoice.cost_split)
      await applyWzToInvoice(invoice.id, { force: false }).catch(() => null)
    await checkInvoiceWz(invoice.id, { reset: true }).catch(() => null)
    return NextResponse.json({ ok: true, linked: toLink.length })
  }
  if (body.action === 'apply') {
    const res = await applyWzToInvoice(invoice.id, { force: true })
    if (!res.ok) return NextResponse.json({ error: res.error }, { status: 400 })
    await checkInvoiceWz(invoice.id, { reset: true }).catch(() => null)
    return NextResponse.json(res)
  }
  if (body.action === 'recheck') {
    const check = await checkInvoiceWz(invoice.id)
    return NextResponse.json({ ok: true, check })
  }
  if (body.action === 'approve') {
    // Zatwierdza księgowa albo osoba z dostępem do księgowości firmy
    const canApprove = await canAccessCompany(user, invoice.company_id, { view: 'accounting', write: true })
    if (!canApprove) return NextResponse.json({ error: WZ_T.errAccess }, { status: 403 })
    if (!invoice.wz_check) await checkInvoiceWz(invoice.id).catch(() => null)
    const res = await approveInvoiceWz(invoice.id, user.id)
    if (!res.ok) return NextResponse.json({ error: res.error }, { status: 400 })
    return NextResponse.json({ ok: true })
  }
  return NextResponse.json({ error: WZ_T.errAction }, { status: 400 })
}

/** DELETE ?noteId=… — odłącza WZ od faktury (opis faktury zostaje); matched_at zostaje, więc WZ nie wróci sama do tej faktury. */
export async function DELETE(request: NextRequest, ctx: Ctx) {
  const r = await load(ctx, true)
  if (r.error) return r.error
  const noteId = request.nextUrl.searchParams.get('noteId')
  if (!noteId) return NextResponse.json({ error: WZ_T.errNotFound }, { status: 400 })
  const { error } = await r.supabase
    .from('received_delivery_notes')
    .update({ invoice_id: null, matched_at: new Date().toISOString(), updated_at: new Date().toISOString() })
    .eq('id', noteId)
    .eq('invoice_id', r.invoice.id)
  if (error) return NextResponse.json({ error: safeErrorText(error?.message) }, { status: 400 })
  await checkInvoiceWz(r.invoice.id, { reset: true }).catch(() => null)
  return NextResponse.json({ ok: true })
}

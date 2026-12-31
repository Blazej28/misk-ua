import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireCompanyAccess } from '@/lib/auth/company-access'
import { amountsMatch, approverLabel, canApprove, levelFor } from '@/lib/produkcja/core'
import { UUID, belongs, cleanPoInput, date, dbError, loadPoSettings, ownProject, text } from '@/lib/produkcja/server'
import { safeErrorText } from '@/lib/security/safe-error'
import { todayInCountry } from '@/lib/today'

export const dynamic = 'force-dynamic'
type Params = { params: Promise<{ id: string }> }
type Po = Record<string, unknown> & {
  id: string
  company_id: string
  status: string
  net_total: number
  supplier_nip: string | null
  supplier_name: string
  requested_by: string | null
}

async function load(id: string) {
  if (!UUID.test(id)) return null
  const { data } = await createServiceRoleClient()
    .from('purchase_orders')
    .select('*, projects(name)')
    .eq('id', id)
    .maybeSingle()
  return data as Po | null
}

const nameKey = (s: string | null | undefined) =>
  (s ?? '')
    .toLowerCase()
    .replace(/sp\.? z o\.?o\.?|s\.a\.|sp\. j\.|s\.c\.|[^a-ząćęłńóśźż0-9]/g, '')
    .slice(0, 12)

/** GET /api/produkcja/zamowienia/[id] — zamówienie, kandydaci WZ i faktur od tego dostawcy, wynik dopasowania. */
export async function GET(_request: NextRequest, { params }: Params) {
  const { id } = await params
  const po = await load(id)
  if (!po) return apiError(404, 'order_not_found')
  const g = await requireCompanyAccess(po.company_id, { module: 'purchase_orders', view: 'documents' })
  if (g.error) return g.error
  const supabase = createServiceRoleClient()
  const sameSupplier = (nip: string | null, name: string | null) =>
    po.supplier_nip && nip ? nip.replace(/\D/g, '') === po.supplier_nip : nameKey(name) === nameKey(po.supplier_name)
  const [notes, invoices] = await Promise.all([
    supabase
      .from('received_delivery_notes')
      .select('id, number, issue_date, supplier_name, supplier_nip, invoice_id')
      .eq('company_id', po.company_id)
      .order('issue_date', { ascending: false })
      .limit(300),
    supabase
      .from('ksef_imported_invoices')
      .select(
        'id, invoice_number, issue_date, seller_name, seller_nip, net_amount, gross_amount, currency, payment_status, review_status, notes',
      )
      .eq('company_id', po.company_id)
      .eq('subject_type', 'Subject2')
      .order('issue_date', { ascending: false })
      .limit(400),
  ])
  const noteList = (notes.data ?? []).filter(n =>
    sameSupplier(n.supplier_nip as string | null, n.supplier_name as string | null),
  )
  const invList = (invoices.data ?? []).filter(i =>
    sameSupplier(i.seller_nip as string | null, i.seller_name as string | null),
  )
  const invoice = invList.find(i => i.id === po.invoice_id) ?? null
  const note = noteList.find(n => n.id === po.delivery_note_id) ?? null
  const settings = await loadPoSettings(po.company_id)
  const level = levelFor(settings.levels, Number(po.net_total))
  const own = po.requested_by === g.access.user.id && g.access.role !== 'company_owner' && !g.access.isSuperAdmin
  const net = Number(po.net_total)
  const invNet = invoice ? Number(invoice.net_amount) : null
  return NextResponse.json({
    order: po,
    approver: level.who,
    approver_label: approverLabel(level.who),
    can_approve: po.status === 'to_approve' && !own && canApprove(g.access.role, level.who, g.access.isSuperAdmin),
    notes: noteList,
    invoices: invList,
    match: {
      has_delivery: !!(po.delivery_note_id || po.delivery_note_number || po.delivered_at),
      has_invoice: !!invoice,
      amount_ok: invNet === null ? null : amountsMatch(net, invNet),
      difference: invNet === null ? null : Math.round((invNet - net) * 100) / 100,
      note,
      invoice,
    },
  })
}

/** PATCH /api/produkcja/zamowienia/[id] — zmiana pól; zmiana kwoty zatwierdzonego zamówienia wymaga ponownego zatwierdzenia. */
export async function PATCH(request: NextRequest, { params }: Params) {
  const { id } = await params
  const po = await load(id)
  if (!po) return apiError(404, 'order_not_found')
  const g = await requireCompanyAccess(po.company_id, {
    module: 'purchase_orders',
    permission: 'documents',
    write: true,
  })
  if (g.error) return g.error
  if (['closed', 'cancelled'].includes(po.status))
    return NextResponse.json({ error: 'Zamówienie jest zamknięte' }, { status: 400 })
  const b = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const { fields, error: invalid } = cleanPoInput(b, true)
  if (invalid) return NextResponse.json({ error: invalid }, { status: 400 })
  if (fields.project_id) fields.project_id = await ownProject(po.company_id, fields.project_id as string)
  // Każda zmiana dostawcy, pozycji, waluty albo kwoty zatwierdzonego zamówienia wymaga ponownego zatwierdzenia
  // (nie tylko zmiana sumy) – C-5, przegląd 15.12
  const MATERIAL = ['supplier_name', 'supplier_nip', 'lines', 'currency', 'net_total']
  const norm = (v: unknown): unknown =>
    Array.isArray(v)
      ? v.map(norm)
      : v && typeof v === 'object'
        ? Object.fromEntries(
            Object.keys(v as object)
              .sort()
              .map(k => [k, norm((v as Record<string, unknown>)[k])]),
          )
        : typeof v === 'number' || (typeof v === 'string' && v.trim() !== '' && !isNaN(Number(v)))
          ? Number(v)
          : (v ?? null) === ''
            ? null
            : (v ?? null)
  const changed = (k: string) =>
    k in fields && JSON.stringify(norm(fields[k])) !== JSON.stringify(norm((po as Record<string, unknown>)[k]))
  // Dostarczone zamówienie (dostawca, pozycje, kwoty) jest już podstawą faktury i WZ: bez zmian materiałowych (H-08)
  if (po.status === 'delivered' && MATERIAL.some(changed))
    return NextResponse.json(
      { error: 'Zamówienie jest już dostarczone – dostawcy, pozycji i kwot nie można zmienić. Załóż nowe zamówienie.' },
      { status: 400 },
    )
  if (['to_approve', 'approved', 'ordered'].includes(po.status) && MATERIAL.some(changed)) {
    Object.assign(fields, { status: 'to_approve', approved_by: null, approved_by_name: null, approved_at: null })
  }
  // Warunkowo: zmiana tylko, gdy status jest wciąż ten sam co przy odczycie (wyścig ze „Zatwierdź”)
  const { data: done, error } = await createServiceRoleClient()
    .from('purchase_orders')
    .update({ ...fields, updated_at: new Date().toISOString() })
    .eq('id', id)
    .eq('status', po.status)
    .select('id')
  if (error) return dbError(error.message)
  if (!done?.length)
    return NextResponse.json({ error: 'Zamówienie zmieniło się w międzyczasie – odśwież' }, { status: 409 })
  return NextResponse.json({ ok: true, status: fields.status ?? po.status })
}

/**
 * POST /api/produkcja/zamowienia/[id] { action }:
 *  submit, approve, reject (reason), ordered (date), delivered (date, delivery_note_id?, delivery_note_number?),
 *  link_invoice (invoice_id | null), close, cancel, reopen
 */
export async function POST(request: NextRequest, { params }: Params) {
  const { id } = await params
  const po = await load(id)
  if (!po) return apiError(404, 'order_not_found')
  const g = await requireCompanyAccess(po.company_id, {
    module: 'purchase_orders',
    permission: 'documents',
    write: true,
  })
  if (g.error) return g.error
  const a = g.access
  const b = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const today = todayInCountry()
  const now = new Date().toISOString()
  let upd: Record<string, unknown> = {}
  const bad = (msg: string) => NextResponse.json({ error: msg }, { status: 400 })
  switch (b.action) {
    case 'submit':
      if (!['draft', 'rejected'].includes(po.status)) return bad('Tego zamówienia nie można wysłać do zatwierdzenia')
      upd = { status: 'to_approve', reject_reason: null }
      break
    case 'approve': {
      if (po.status !== 'to_approve') return bad('Zamówienie nie czeka na zatwierdzenie')
      const { levels } = await loadPoSettings(po.company_id)
      const level = levelFor(levels, Number(po.net_total))
      if (po.requested_by === a.user.id && a.role !== 'company_owner' && !a.isSuperAdmin)
        return bad('Nie możesz zatwierdzić własnego zamówienia')
      if (!canApprove(a.role, level.who, a.isSuperAdmin))
        return NextResponse.json({ error: `To zamówienie zatwierdza: ${approverLabel(level.who)}` }, { status: 403 })
      upd = {
        status: 'approved',
        approval_level: level.who,
        approved_by: a.user.id,
        approved_by_name: a.user.name,
        approved_at: now,
        reject_reason: null,
      }
      break
    }
    case 'reject': {
      if (po.status !== 'to_approve') return bad('Zamówienie nie czeka na zatwierdzenie')
      const { levels } = await loadPoSettings(po.company_id)
      if (!canApprove(a.role, levelFor(levels, Number(po.net_total)).who, a.isSuperAdmin))
        return NextResponse.json({ error: 'Nie możesz odrzucić tego zamówienia' }, { status: 403 })
      upd = {
        status: 'rejected',
        reject_reason: text(b.reason, 500) ?? 'Bez podanej przyczyny',
        approved_by: a.user.id,
        approved_by_name: a.user.name,
        approved_at: now,
      }
      break
    }
    case 'ordered':
      if (po.status !== 'approved') return bad('Najpierw zamówienie musi zostać zatwierdzone')
      upd = { status: 'ordered', ordered_at: date(b.date) ?? today }
      break
    case 'delivered': {
      if (!['approved', 'ordered', 'delivered'].includes(po.status))
        return bad('Dostawę zapisuje się dla zatwierdzonego zamówienia')
      const noteId = await belongs(
        'received_delivery_notes',
        typeof b.delivery_note_id === 'string' ? b.delivery_note_id : null,
        po.company_id,
      )
      upd = {
        status: 'delivered',
        delivered_at: date(b.date) ?? today,
        delivery_note_id: noteId,
        delivery_note_number: text(b.delivery_note_number, 100),
      }
      break
    }
    case 'link_invoice': {
      const invId = await belongs(
        'ksef_imported_invoices',
        typeof b.invoice_id === 'string' ? b.invoice_id : null,
        po.company_id,
      )
      if (b.invoice_id && !invId) return bad('Nie znaleziono tej faktury')
      upd = { invoice_id: invId }
      break
    }
    case 'close':
      if (!['delivered', 'ordered', 'approved'].includes(po.status)) return bad('Zamknąć można zamówienie zatwierdzone')
      upd = { status: 'closed' }
      break
    case 'cancel':
      if (po.status === 'closed') return bad('Zamówienie jest już rozliczone')
      upd = { status: 'cancelled' }
      break
    case 'reopen':
      if (!['cancelled', 'rejected', 'closed'].includes(po.status)) return bad('Zamówienie jest otwarte')
      upd = { status: 'draft', approved_by: null, approved_by_name: null, approved_at: null }
      break
    default:
      return bad('Nieznana operacja')
  }
  // Warunkowy zapis: status (i przy zatwierdzaniu kwota) jak przy odczycie – PATCH w tym samym czasie
  // nie przejdzie z zatwierdzeniem starej wersji (C-5)
  let q = createServiceRoleClient()
    .from('purchase_orders')
    .update({ ...upd, updated_at: now })
    .eq('id', id)
    .eq('status', po.status)
  if (b.action === 'approve' || b.action === 'reject') q = q.eq('net_total', po.net_total)
  const { data: done, error } = await q.select('id')
  if (error) return dbError(error.message)
  if (!done?.length)
    return NextResponse.json({ error: 'Zamówienie zmieniło się w międzyczasie – odśwież' }, { status: 409 })
  return NextResponse.json({ ok: true })
}

export async function DELETE(_request: NextRequest, { params }: Params) {
  const { id } = await params
  const po = await load(id)
  if (!po) return apiError(404, 'order_not_found')
  const g = await requireCompanyAccess(po.company_id, {
    module: 'purchase_orders',
    permission: 'documents',
    write: true,
  })
  if (g.error) return g.error
  if (po.status !== 'draft')
    return NextResponse.json({ error: 'Usunąć można tylko szkic. Inne zamówienie anuluj.' }, { status: 400 })
  const { error } = await createServiceRoleClient().from('purchase_orders').delete().eq('id', id)
  if (error) return dbError(error.message)
  return NextResponse.json({ ok: true })
}

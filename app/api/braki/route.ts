import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { canAccessCompany, requireUser } from '@/lib/auth/company-access'
import { isCompanyAccountant } from '@/lib/braki/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { isMissingKind, isMissingStatus, type MissingItem } from '@/lib/braki/core'
import { safeErrorStatus, safeErrorText } from '@/lib/security/safe-error'

export const dynamic = 'force-dynamic'

const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/
const COLS =
  'id, company_id, month, kind, description, amount, op_date, counterparty, bank_tx_id, status, client_note, created_at, sent_at, resolved_at'

/**
 * GET /api/braki?company_id=…[&month=RRRR-MM] – Lista braków firmy: z month pozycje miesiąca
 * (bez usuniętych), bez month – otwarte pozycje ze wszystkich miesięcy (Panel klienta).
 */
export async function GET(request: NextRequest) {
  const u = await requireUser()
  if (u.error) return u.error
  const sp = request.nextUrl.searchParams
  const companyId = sp.get('company_id') ?? ''
  if (!(await canAccessCompany(u.user, companyId, { view: 'accounting' }))) return apiError(403, 'company_forbidden')
  const month = sp.get('month') ?? ''
  let q = createServiceRoleClient().from('missing_requests').select(COLS).eq('company_id', companyId)
  if (MONTH_RE.test(month)) q = q.eq('month', month).neq('status', 'cancelled')
  else q = q.eq('status', 'open')
  const { data, error } = await q.order('month').order('created_at').limit(500)
  if (error) {
    // przed migracją 347 – pusta lista zamiast błędu na Panelu klienta
    if (/missing_requests/.test(error.message)) return NextResponse.json({ items: [], ready: false })
    return NextResponse.json({ error: safeErrorText(error.message) }, { status: safeErrorStatus(error.message) })
  }
  return NextResponse.json({
    items: (data ?? []) as MissingItem[],
    accountant: await isCompanyAccountant(u.user, companyId),
    ready: true,
  })
}

/** POST /api/braki { company_id, month, items: [{ kind, description, amount?, op_date?, counterparty?, bank_tx_id? }] } */
export async function POST(request: NextRequest) {
  const u = await requireUser()
  if (u.error) return u.error
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const companyId = String(body.company_id ?? '')
  const month = String(body.month ?? '')
  if (!MONTH_RE.test(month)) return apiError(400, 'invalid_month')
  if (
    !(await canAccessCompany(u.user, companyId, { view: 'accounting', write: true })) ||
    !(await isCompanyAccountant(u.user, companyId))
  )
    return NextResponse.json({ error: 'Braki dodaje księgowa firmy' }, { status: 403 })
  const raw = Array.isArray(body.items) ? (body.items as Record<string, unknown>[]).slice(0, 200) : []
  const rows = []
  for (const r of raw) {
    const description = String(r.description ?? '')
      .trim()
      .slice(0, 500)
    if (!description) return NextResponse.json({ error: 'Wpisz, czego brakuje' }, { status: 400 })
    const amount = r.amount == null || r.amount === '' ? null : Number(String(r.amount).replace(',', '.'))
    if (amount != null && !Number.isFinite(amount))
      return NextResponse.json({ error: 'Nieprawidłowa kwota' }, { status: 400 })
    rows.push({
      company_id: companyId,
      month,
      kind: isMissingKind(r.kind) ? r.kind : 'other',
      description,
      amount: amount == null ? null : Math.round(Math.abs(amount) * 100) / 100,
      op_date: typeof r.op_date === 'string' && DATE_RE.test(r.op_date) ? r.op_date : null,
      counterparty: r.counterparty ? String(r.counterparty).slice(0, 200) : null,
      bank_tx_id: typeof r.bank_tx_id === 'string' && /^[0-9a-f-]{36}$/i.test(r.bank_tx_id) ? r.bank_tx_id : null,
      created_by: u.user.id,
    })
  }
  if (!rows.length) return NextResponse.json({ error: 'Brak pozycji' }, { status: 400 })
  const db = createServiceRoleClient()
  // Operacja z banku dodana już wcześniej (otwarta albo załatwiona) – pomijamy, bez błędu
  const txIds = rows.map(r => r.bank_tx_id).filter(Boolean) as string[]
  let skip = new Set<string>()
  if (txIds.length) {
    const { data } = await db
      .from('missing_requests')
      .select('bank_tx_id')
      .eq('company_id', companyId)
      .in('bank_tx_id', txIds)
      .neq('status', 'cancelled')
    skip = new Set((data ?? []).map(d => d.bank_tx_id as string))
  }
  const fresh = rows.filter(r => !r.bank_tx_id || !skip.has(r.bank_tx_id))
  if (!fresh.length) return NextResponse.json({ added: 0, skipped: rows.length })
  const { error } = await db.from('missing_requests').insert(fresh)
  if (error)
    return NextResponse.json({ error: safeErrorText(error.message) }, { status: safeErrorStatus(error.message) })
  return NextResponse.json({ added: fresh.length, skipped: rows.length - fresh.length })
}

/**
 * PATCH /api/braki { company_id, id, status, client_note? }
 *  klient: open → not_needed („Nie mam / nie dotyczy” z wyjaśnieniem) albo z powrotem open,
 *          open → delivered tylko z document_id dokumentu tej firmy (plik wgrany przy pozycji),
 *  księgowa: każdy status (delivered = „Dostarczone”, cancelled = usunięcie pozycji).
 */
export async function PATCH(request: NextRequest) {
  const u = await requireUser()
  if (u.error) return u.error
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const companyId = String(body.company_id ?? '')
  const id = String(body.id ?? '')
  const status = body.status
  if (!isMissingStatus(status) || !/^[0-9a-f-]{36}$/i.test(id)) return apiError(400, 'invalid_data')
  if (!(await canAccessCompany(u.user, companyId, { view: 'accounting', write: true })))
    return apiError(403, 'company_forbidden')
  const accountant = await isCompanyAccountant(u.user, companyId)
  // Klient: „dostarczone” tylko razem z dokumentem dodanym w tej firmie („Czego od Ciebie potrzebujemy” → „Wgraj plik”)
  const documentId =
    typeof body.document_id === 'string' && /^[0-9a-f-]{36}$/i.test(body.document_id) ? body.document_id : null
  let docNote: string | null = null
  if (!accountant && status === 'delivered') {
    if (!documentId) return NextResponse.json({ error: 'Dodaj plik z dokumentem' }, { status: 400 })
    const { data: doc } = await createServiceRoleClient()
      .from('documents')
      .select('id, file_name, original_file_name')
      .eq('id', documentId)
      .eq('company_id', companyId)
      .maybeSingle()
    if (!doc) return NextResponse.json({ error: 'Nie znaleziono dodanego pliku' }, { status: 404 })
    docNote = `Dodano plik: ${String(doc.original_file_name || doc.file_name).slice(0, 200)}`
  } else if (!accountant && status !== 'not_needed' && status !== 'open')
    return NextResponse.json({ error: 'Ten status ustawia księgowa' }, { status: 403 })
  const note = docNote ?? (body.client_note == null ? undefined : String(body.client_note).trim().slice(0, 500) || null)
  const { data, error } = await createServiceRoleClient()
    .from('missing_requests')
    .update({
      status,
      ...(note !== undefined ? { client_note: note } : {}),
      resolved_by: status === 'open' ? null : u.user.id,
      resolved_at: status === 'open' ? null : new Date().toISOString(),
    })
    .eq('id', id)
    .eq('company_id', companyId)
    .select('id')
  if (error)
    return NextResponse.json({ error: safeErrorText(error.message) }, { status: safeErrorStatus(error.message) })
  if (!data?.length) return apiError(404, 'item_not_found')
  return NextResponse.json({ ok: true })
}

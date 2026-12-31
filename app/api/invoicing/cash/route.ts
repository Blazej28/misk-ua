import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { guardCompany, dbError } from '@/lib/invoicing/api-guard'
import { loadCash, loadHistory } from '@/lib/cash/cash-store'
import { CASH_T } from '@/lib/cash/cash-texts'
import { round2 } from '@/lib/utils'
import { isRequestRepeat, parseRequestKey } from '@/lib/http/request-key'
import { safeErrorText } from '@/lib/security/safe-error'
import { todayInCountry } from '@/lib/today'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

const missingTable = (msg: string) =>
  /company_cash_entries|deleted_at/.test(msg) && /(does not exist|schema cache|not find)/i.test(msg)
const NO_TABLE = CASH_T.noTable

/**
 * GET /api/invoicing/cash?company_id[&summary=1] — stan kasy (gotówka w firmie) z listą ruchów i historią zmian.
 */
export async function GET(request: NextRequest) {
  const companyId = request.nextUrl.searchParams.get('company_id')
  const g = await guardCompany(companyId, undefined, 'bank')
  if (g.error) return g.error
  try {
    const cash = await loadCash(companyId!)
    if (request.nextUrl.searchParams.get('summary') === '1') {
      return NextResponse.json({
        balance: cash.balance,
        currency: cash.currency,
        lastDate: cash.lastDate,
        opening: cash.opening,
        count: cash.moves.length,
      })
    }
    const history = await loadHistory(companyId!, cash.moves)
    return NextResponse.json({ ...cash, history })
  } catch (e) {
    const msg = (e as Error).message
    if (missingTable(msg)) return NextResponse.json({ error: NO_TABLE }, { status: 503 })
    return dbError(msg)
  }
}

const KINDS = ['opening', 'in', 'out', 'include', 'exclude', 'count'] as const
const REF_TYPES = ['bank_tx', 'purchase', 'sale_payment', 'sale_invoice', 'ksef_sale', 'document']
const isDate = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v)
const parseAmount = (v: unknown) =>
  round2(
    Number(
      String(v ?? '')
        .replace(',', '.')
        .replace(/\s/g, ''),
    ),
  )

/**
 * POST /api/invoicing/cash — body { company_id, kind, entry_date, amount, description, ref_type, ref_id }
 *  - opening: stan początkowy (poprzedni zostaje w historii jako zastąpiony),
 *  - in / out: dodanie / odjęcie kwoty (wpłata do kasy KP / wypłata z kasy KW),
 *  - count: „Ustaw aktualny stan” – policzona gotówka; zapisujemy korektę in/out o różnicę do salda,
 *  - exclude: „Nie licz” pozycji policzonej automatycznie,
 *  - include: „Licz do kasy” operacji z wyciągu.
 * Nic nie jest kasowane: zastąpione wpisy dostają deleted_at / deleted_by i zostają w historii.
 */
export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const companyId = typeof body.company_id === 'string' ? body.company_id : null
  const g = await guardCompany(companyId, 'bank', undefined, undefined, true)
  if (g.error) return g.error
  const kind = String(body.kind) as (typeof KINDS)[number]
  if (!KINDS.includes(kind)) return NextResponse.json({ error: CASH_T.errKind }, { status: 400 })
  const db = createServiceRoleClient()
  const now = new Date().toISOString()
  const today = todayInCountry()
  const softDelete = { deleted_at: now, deleted_by: g.user.id }
  const key = parseRequestKey(body.request_key)
  const row: Record<string, unknown> = { company_id: companyId, created_by: g.user.id, entry_date: today, amount: 0 }
  const description = typeof body.description === 'string' ? body.description.trim().slice(0, 300) || null : null

  try {
    if (kind === 'count') {
      const counted = parseAmount(body.amount)
      if (!Number.isFinite(counted) || counted < 0)
        return NextResponse.json({ error: CASH_T.errAmount }, { status: 400 })
      return await saveCount({
        db,
        companyId: companyId!,
        counted,
        date: isDate(body.entry_date) ? body.entry_date : today,
        description,
        userId: g.user.id,
        key,
      })
    } else if (kind === 'opening' || kind === 'in' || kind === 'out') {
      const amount = parseAmount(body.amount)
      if (!isDate(body.entry_date)) return NextResponse.json({ error: CASH_T.errDate }, { status: 400 })
      if (!Number.isFinite(amount) || (kind !== 'opening' && amount <= 0))
        return NextResponse.json({ error: CASH_T.errAmount }, { status: 400 })
      row.entry_date = body.entry_date
      row.amount = kind === 'opening' ? amount : Math.abs(amount)
      row.description = description
    } else {
      const refType = String(body.ref_type)
      const refId = typeof body.ref_id === 'string' ? body.ref_id : ''
      if (!REF_TYPES.includes(refType) || !refId) return NextResponse.json({ error: CASH_T.errRef }, { status: 400 })
      if (kind === 'include' && refType !== 'bank_tx')
        return NextResponse.json({ error: CASH_T.errIncludeBank }, { status: 400 })
      // Wskazany wpis musi być z tej firmy – dla każdego rodzaju, nie tylko operacji z wyciągu (A-L13, przegląd 15.12)
      const REF_TABLE: Record<string, string> = {
        bank_tx: 'bank_transactions',
        purchase: 'ksef_imported_invoices',
        ksef_sale: 'ksef_imported_invoices',
        document: 'documents',
        sale_payment: 'sales_invoice_payments',
        sale_invoice: 'sales_invoices',
      }
      const table = REF_TABLE[refType]
      if (table) {
        const { data: ref } = await db
          .from(table)
          .select('id')
          .eq('id', refId)
          .eq('company_id', companyId!)
          .maybeSingle()
        if (!ref) return NextResponse.json({ error: CASH_T.errTx }, { status: 404 })
      }
      row.ref_type = refType
      row.ref_id = refId
    }
    row.kind = kind

    if (kind === 'opening') {
      const { error } = await db
        .from('company_cash_entries')
        .update(softDelete)
        .eq('company_id', companyId!)
        .eq('kind', 'opening')
        .is('deleted_at', null)
      if (error) throw new Error(error.message)
    }
    if (kind === 'include' || kind === 'exclude') {
      // jedna decyzja na pozycję: nowa zastępuje poprzednią (poprzednia zostaje w historii)
      const { error } = await db
        .from('company_cash_entries')
        .update(softDelete)
        .eq('company_id', companyId!)
        .in('kind', ['include', 'exclude'])
        .eq('ref_type', row.ref_type as string)
        .eq('ref_id', row.ref_id as string)
        .is('deleted_at', null)
      if (error) throw new Error(error.message)
    }
    const { data, error } = await db
      .from('company_cash_entries')
      .insert({ ...row, request_key: key })
      .select('id')
      .single()
    // Drugie kliknięcie albo ponowienie po zerwanym połączeniu: ruch z tej próby już jest w kasie
    if (isRequestRepeat(error)) return NextResponse.json({ ok: true, kind, amount: row.amount, repeated: true })
    if (error) throw new Error(error.message)
    return NextResponse.json({ ok: true, id: data.id, kind, amount: row.amount })
  } catch (e) {
    const msg = (e as Error).message
    if (missingTable(msg)) return NextResponse.json({ error: NO_TABLE }, { status: 503 })
    return dbError(msg)
  }
}

/**
 * „Ustaw aktualny stan”: korekta o różnicę do salda. Różnicę liczy program, a baza przyjmuje ją tylko, gdy od policzenia
 * nikt nie zmienił wpisów kasy; w przeciwnym razie liczymy od nowa (druga ta sama próba daje wtedy różnicę 0).
 */
async function saveCount(o: {
  db: ReturnType<typeof createServiceRoleClient>
  companyId: string
  counted: number
  date: string
  description: string | null
  userId: string
  key: string | null
}) {
  for (let i = 0; i < 10; i++) {
    const { data: version, error: vErr } = await o.db.rpc('misk_cash_version', { p_company: o.companyId })
    if (vErr) throw new Error(vErr.message)
    const cash = await loadCash(o.companyId)
    const diff = round2(o.counted - cash.balance)
    if (Math.abs(diff) < 0.005) return NextResponse.json({ ok: true, diff: 0 })
    const kind = diff > 0 ? 'in' : 'out'
    const { data: id, error } = await o.db.rpc('misk_cash_count', {
      p_company: o.companyId,
      p_version: version,
      p_kind: kind,
      p_date: o.date,
      p_amount: Math.abs(diff),
      p_description: [CASH_T.countNote(o.counted, cash.balance), o.description].filter(Boolean).join(' · '),
      p_user: o.userId,
      p_key: o.key,
    })
    if (error) throw new Error(error.message)
    if (id) return NextResponse.json({ ok: true, id, kind, amount: Math.abs(diff) })
  }
  return NextResponse.json({ error: CASH_T.errBusy }, { status: 409 })
}

/**
 * DELETE /api/invoicing/cash?company_id&id — usuwa wpis z salda (ręczny ruch, stan początkowy, „Nie licz” / „Licz do kasy”).
 * Wpis zostaje w historii z informacją, kto i kiedy go usunął.
 */
export async function DELETE(request: NextRequest) {
  const companyId = request.nextUrl.searchParams.get('company_id')
  const id = request.nextUrl.searchParams.get('id')
  const refType = request.nextUrl.searchParams.get('ref_type')
  const refId = request.nextUrl.searchParams.get('ref_id')
  const g = await guardCompany(companyId, 'bank', undefined, undefined, true)
  if (g.error) return g.error
  const db = createServiceRoleClient()
  let q = db
    .from('company_cash_entries')
    .update({ deleted_at: new Date().toISOString(), deleted_by: g.user.id })
    .eq('company_id', companyId!)
    .is('deleted_at', null)
  if (id) q = q.eq('id', id)
  else if (refType && refId) q = q.eq('kind', 'exclude').eq('ref_type', refType).eq('ref_id', refId)
  else return NextResponse.json({ error: CASH_T.errEntry }, { status: 400 })
  const { error } = await q
  if (error)
    return missingTable(error.message)
      ? NextResponse.json({ error: NO_TABLE }, { status: 503 })
      : dbError(error.message)
  return NextResponse.json({ ok: true })
}

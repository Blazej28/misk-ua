import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { guardCompany, dbError } from '@/lib/invoicing/api-guard'
import { loadCash, loadHistory } from '@/lib/cash/cash-store'
import { round2 } from '@/lib/cash/cash-core'
import { CASH_T } from '@/lib/cash/cash-texts'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

const missingTable = (msg: string) => /company_cash_entries|deleted_at/.test(msg) && /(does not exist|schema cache|not find)/i.test(msg)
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
      return NextResponse.json({ balance: cash.balance, currency: cash.currency, lastDate: cash.lastDate, opening: cash.opening, count: cash.moves.length })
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
const parseAmount = (v: unknown) => round2(Number(String(v ?? '').replace(',', '.').replace(/\s/g, '')))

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
  const g = await guardCompany(companyId, 'bank')
  if (g.error) return g.error
  let kind = String(body.kind) as (typeof KINDS)[number]
  if (!KINDS.includes(kind)) return NextResponse.json({ error: CASH_T.errKind }, { status: 400 })
  const db = createServiceRoleClient()
  const now = new Date().toISOString()
  const today = now.slice(0, 10)
  const softDelete = { deleted_at: now, deleted_by: g.user.id }
  const row: Record<string, unknown> = { company_id: companyId, created_by: g.user.id, entry_date: today, amount: 0 }
  const description = typeof body.description === 'string' ? body.description.trim().slice(0, 300) || null : null

  try {
    if (kind === 'count') {
      const counted = parseAmount(body.amount)
      if (!Number.isFinite(counted) || counted < 0) return NextResponse.json({ error: CASH_T.errAmount }, { status: 400 })
      const cash = await loadCash(companyId!)
      const diff = round2(counted - cash.balance)
      if (Math.abs(diff) < 0.005) return NextResponse.json({ ok: true, diff: 0 })
      kind = diff > 0 ? 'in' : 'out'
      row.entry_date = isDate(body.entry_date) ? body.entry_date : today
      row.amount = Math.abs(diff)
      row.description = [CASH_T.countNote(counted, cash.balance), description].filter(Boolean).join(' · ')
    } else if (kind === 'opening' || kind === 'in' || kind === 'out') {
      const amount = parseAmount(body.amount)
      if (!isDate(body.entry_date)) return NextResponse.json({ error: CASH_T.errDate }, { status: 400 })
      if (!Number.isFinite(amount) || (kind !== 'opening' && amount <= 0)) return NextResponse.json({ error: CASH_T.errAmount }, { status: 400 })
      row.entry_date = body.entry_date
      row.amount = kind === 'opening' ? amount : Math.abs(amount)
      row.description = description
    } else {
      const refType = String(body.ref_type)
      const refId = typeof body.ref_id === 'string' ? body.ref_id : ''
      if (!REF_TYPES.includes(refType) || !refId) return NextResponse.json({ error: CASH_T.errRef }, { status: 400 })
      if (kind === 'include' && refType !== 'bank_tx') return NextResponse.json({ error: CASH_T.errIncludeBank }, { status: 400 })
      if (refType === 'bank_tx') {
        const { data: tx } = await db.from('bank_transactions').select('id').eq('id', refId).eq('company_id', companyId!).maybeSingle()
        if (!tx) return NextResponse.json({ error: CASH_T.errTx }, { status: 404 })
      }
      row.ref_type = refType
      row.ref_id = refId
    }
    row.kind = kind

    if (kind === 'opening') {
      const { error } = await db.from('company_cash_entries').update(softDelete).eq('company_id', companyId!).eq('kind', 'opening').is('deleted_at', null)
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
    const { data, error } = await db.from('company_cash_entries').insert(row).select('id').single()
    if (error) throw new Error(error.message)
    return NextResponse.json({ ok: true, id: data.id, kind, amount: row.amount })
  } catch (e) {
    const msg = (e as Error).message
    if (missingTable(msg)) return NextResponse.json({ error: NO_TABLE }, { status: 503 })
    return dbError(msg)
  }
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
  const g = await guardCompany(companyId, 'bank')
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
  if (error) return missingTable(error.message) ? NextResponse.json({ error: NO_TABLE }, { status: 503 }) : dbError(error.message)
  return NextResponse.json({ ok: true })
}

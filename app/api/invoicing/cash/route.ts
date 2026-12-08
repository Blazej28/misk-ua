import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { guardCompany, dbError } from '@/lib/invoicing/api-guard'
import { loadCash } from '@/lib/cash/cash-store'
import { round2 } from '@/lib/cash/cash-core'
import { CASH_T } from '@/lib/cash/cash-texts'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

const missingTable = (msg: string) => /company_cash_entries/.test(msg) && /(does not exist|schema cache|not find)/i.test(msg)
const NO_TABLE = CASH_T.noTable

/**
 * GET /api/invoicing/cash?company_id[&summary=1] — stan kasy (gotówka w firmie) z listą ruchów.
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
    return NextResponse.json(cash)
  } catch (e) {
    const msg = (e as Error).message
    if (missingTable(msg)) return NextResponse.json({ error: NO_TABLE }, { status: 503 })
    return dbError(msg)
  }
}

const KINDS = ['opening', 'in', 'out', 'include', 'exclude'] as const
const REF_TYPES = ['bank_tx', 'purchase', 'sale_payment', 'sale_invoice', 'ksef_sale', 'document']
const isDate = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v)

/**
 * POST /api/invoicing/cash — body { company_id, kind, entry_date, amount, description, ref_type, ref_id }
 *  - opening: stan początkowy (zastępuje poprzedni),
 *  - in / out: ręczna wpłata do kasy / wypłata z kasy,
 *  - exclude: „Nie licz” pozycji policzonej automatycznie,
 *  - include: „Licz do kasy” operacji z wyciągu.
 */
export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const companyId = typeof body.company_id === 'string' ? body.company_id : null
  const g = await guardCompany(companyId, 'bank')
  if (g.error) return g.error
  const kind = String(body.kind) as (typeof KINDS)[number]
  if (!KINDS.includes(kind)) return NextResponse.json({ error: CASH_T.errKind }, { status: 400 })
  const db = createServiceRoleClient()
  const today = new Date().toISOString().slice(0, 10)
  const row: Record<string, unknown> = { company_id: companyId, kind, created_by: g.user.id, entry_date: today, amount: 0 }

  if (kind === 'opening' || kind === 'in' || kind === 'out') {
    const amount = round2(Number(String(body.amount ?? '').replace(',', '.').replace(/\s/g, '')))
    if (!isDate(body.entry_date)) return NextResponse.json({ error: CASH_T.errDate }, { status: 400 })
    if (!Number.isFinite(amount) || (kind !== 'opening' && amount <= 0)) return NextResponse.json({ error: CASH_T.errAmount }, { status: 400 })
    row.entry_date = body.entry_date
    row.amount = kind === 'opening' ? amount : Math.abs(amount)
    row.description = typeof body.description === 'string' ? body.description.trim().slice(0, 300) || null : null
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

  try {
    if (kind === 'opening') {
      const { error } = await db.from('company_cash_entries').delete().eq('company_id', companyId!).eq('kind', 'opening')
      if (error) throw new Error(error.message)
    }
    if (kind === 'include' || kind === 'exclude') {
      // jedna decyzja na pozycję: nowa zastępuje poprzednią
      const { error } = await db.from('company_cash_entries').delete().eq('company_id', companyId!).in('kind', ['include', 'exclude']).eq('ref_type', row.ref_type as string).eq('ref_id', row.ref_id as string)
      if (error) throw new Error(error.message)
    }
    const { data, error } = await db.from('company_cash_entries').insert(row).select('id').single()
    if (error) throw new Error(error.message)
    return NextResponse.json({ ok: true, id: data.id })
  } catch (e) {
    const msg = (e as Error).message
    if (missingTable(msg)) return NextResponse.json({ error: NO_TABLE }, { status: 503 })
    return dbError(msg)
  }
}

/** DELETE /api/invoicing/cash?company_id&id — usuwa wpis (ręczny ruch, stan początkowy, „Nie licz” / „Licz do kasy”). */
export async function DELETE(request: NextRequest) {
  const companyId = request.nextUrl.searchParams.get('company_id')
  const id = request.nextUrl.searchParams.get('id')
  const refType = request.nextUrl.searchParams.get('ref_type')
  const refId = request.nextUrl.searchParams.get('ref_id')
  const g = await guardCompany(companyId, 'bank')
  if (g.error) return g.error
  const db = createServiceRoleClient()
  let q = db.from('company_cash_entries').delete().eq('company_id', companyId!)
  if (id) q = q.eq('id', id)
  else if (refType && refId) q = q.eq('kind', 'exclude').eq('ref_type', refType).eq('ref_id', refId)
  else return NextResponse.json({ error: CASH_T.errEntry }, { status: 400 })
  const { error } = await q
  if (error) return dbError(error.message)
  return NextResponse.json({ ok: true })
}

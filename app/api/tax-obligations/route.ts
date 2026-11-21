import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireCompanyAccess, requireRowCompanyAccess } from '@/lib/auth/company-access'
import { isAccountantFor } from '@/lib/tax/access'
import { matchTaxPayments, notifyTaxDue, recomputeObligations } from '@/lib/tax/payments'
import { paymentState } from '@/lib/tax/match'

export const dynamic = 'force-dynamic'

const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/
const TYPES = new Set(['VAT', 'PIT', 'PIT4', 'CIT', 'ZUS', 'ZUS_SPOLKA', 'PPK', 'OTHER'])
const round2 = (n: number) => Math.round(n * 100) / 100

/**
 * GET /api/tax-obligations?company_id&month=YYYY-MM
 * Zobowiązania firmy (szkice widzi tylko księgowa) z przypisanymi przelewami z wyciągu.
 */
export async function GET(request: NextRequest) {
  const sp = request.nextUrl.searchParams
  const companyId = sp.get('company_id')
  const g = await requireCompanyAccess(companyId, { view: 'finance' })
  if (g.error) return g.error
  const accountant = isAccountantFor(g.access)
  const month = sp.get('month')
  const supabase = createServiceRoleClient()
  let q = supabase.from('tax_obligations').select('*').eq('company_id', companyId!).order('month', { ascending: false }).order('tax_type')
  if (month && MONTH_RE.test(month)) q = q.eq('month', month)
  if (!accountant) q = q.not('sent_at', 'is', null)
  const { data, error } = await q.limit(500)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  const ids = (data ?? []).map(o => o.id)
  const { data: pays } = ids.length
    ? await supabase
        .from('tax_obligation_payments')
        .select('id, obligation_id, bank_transaction_id, amount, payment_date, source, bank_transactions(title, counterparty_name, amount)')
        .in('obligation_id', ids)
        .order('payment_date')
    : { data: [] }
  const obligations = (data ?? []).map(o => {
    const payments = (pays ?? []).filter(p => p.obligation_id === o.id)
    return { ...o, payments, payment_state: paymentState(Number(o.amount), Number(o.paid_amount || 0)) }
  })
  return NextResponse.json({ obligations, can_edit: accountant })
}

interface Item {
  tax_type: string
  amount: number | string
  due_date?: string | null
  account_number?: string | null
  notes?: string | null
}

/**
 * POST { company_id, month, items: [{ tax_type, amount, due_date, account_number?, notes? }], send?: boolean }
 * Księgowa zapisuje kwoty z rozliczenia miesiąca. send=true: zatwierdza i wysyła klientowi
 * (powiadomienie + „do zapłaty” na pulpicie), a potem dopasowuje przelewy z wyciągu.
 */
export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => ({}))
  const companyId: string | undefined = body.company_id
  const g = await requireCompanyAccess(companyId, { permission: 'finance' })
  if (g.error) return g.error
  if (!isAccountantFor(g.access)) return NextResponse.json({ error: 'Kwoty podatków wpisuje i wysyła księgowa' }, { status: 403 })
  const month: string = body.month ?? ''
  if (!MONTH_RE.test(month)) return NextResponse.json({ error: 'Nieprawidłowy okres' }, { status: 400 })
  const items: Item[] = Array.isArray(body.items) ? body.items : []
  const send = body.send === true
  const clean = []
  for (const it of items) {
    if (!TYPES.has(it.tax_type)) return NextResponse.json({ error: `Nieznany typ: ${it.tax_type}` }, { status: 400 })
    const amount = round2(Number(String(it.amount ?? '').replace(/\s/g, '').replace(',', '.')))
    if (!Number.isFinite(amount) || amount < 0) return NextResponse.json({ error: `Nieprawidłowa kwota ${it.tax_type}` }, { status: 400 })
    if (it.due_date && !DATE_RE.test(it.due_date)) return NextResponse.json({ error: `Nieprawidłowy termin ${it.tax_type}` }, { status: 400 })
    clean.push({
      tax_type: it.tax_type,
      amount,
      due_date: it.due_date || null,
      account_number: it.account_number ? String(it.account_number).replace(/[^\d ]/g, '').trim().slice(0, 40) || null : null,
      notes: it.notes ? String(it.notes).slice(0, 1000) : null,
    })
  }
  if (!clean.length) return NextResponse.json({ error: 'Wpisz co najmniej jedną kwotę' }, { status: 400 })

  const supabase = createServiceRoleClient()
  const now = new Date().toISOString()
  const userId = g.access.user.id
  const { data: existing } = await supabase
    .from('tax_obligations')
    .select('id, tax_type, amount, due_date, sent_at')
    .eq('company_id', companyId!)
    .eq('month', month)
  const saved: { id: string; month: string; tax_type: string; amount: number; due_date: string | null; changed: boolean }[] = []
  for (const it of clean) {
    const prev = (existing ?? []).find(e => e.tax_type === it.tax_type)
    const sendFields = send ? { approved: true, approved_by: userId, approved_at: now, sent_at: now, sent_by: userId } : {}
    const changed = !prev || !prev.sent_at || Number(prev.amount) !== it.amount || (prev.due_date ?? null) !== it.due_date
    if (prev) {
      const { error } = await supabase
        .from('tax_obligations')
        .update({ ...it, ...sendFields, updated_at: now })
        .eq('id', prev.id)
      if (error) return NextResponse.json({ error: error.message }, { status: 500 })
      saved.push({ id: prev.id, month, ...it, changed })
    } else {
      const { data, error } = await supabase
        .from('tax_obligations')
        .insert({ company_id: companyId, month, ...it, ...sendFields, status: 'pending', paid_amount: 0, created_by_user_id: userId })
        .select('id')
        .single()
      if (error) return NextResponse.json({ error: error.message }, { status: 500 })
      saved.push({ id: data.id, month, ...it, changed })
    }
  }
  // Status po zmianie kwoty (np. nadpłata zamienia się w zapłatę częściową)
  await recomputeObligations(saved.map(s => s.id))

  let matched = 0
  if (send) {
    const toNotify = saved.filter(s => s.changed && s.amount > 0)
    await notifyTaxDue(companyId!, toNotify).catch(() => null)
    const r = await matchTaxPayments(companyId!).catch(() => null)
    matched = r?.linked.length ?? 0
  }
  return NextResponse.json({ ok: true, saved: saved.length, sent: send, matched })
}

// PATCH { id, status?, paid_amount?, paid_at? } – ręczna zmiana zapłaty (np. zapłata spoza wyciągu)
export async function PATCH(request: NextRequest) {
  const body = await request.json().catch(() => ({}))
  const g = await requireRowCompanyAccess('tax_obligations', body?.id, { permission: 'finance' })
  if (g.error) return g.error
  if (!isAccountantFor(g.access)) return NextResponse.json({ error: 'Zapłatę ręcznie oznacza księgowa' }, { status: 403 })
  const { id, status, paid_amount, paid_at } = body
  const update: Record<string, unknown> = { updated_at: new Date().toISOString() }
  if (status && ['pending', 'paid', 'overdue', 'partially_paid'].includes(status)) update.status = status
  if (paid_amount !== undefined && Number.isFinite(Number(paid_amount))) update.paid_amount = round2(Number(paid_amount))
  if (paid_at) update.paid_at = paid_at
  const supabase = createServiceRoleClient()
  const { data, error } = await supabase.from('tax_obligations').update(update).eq('id', id).select().single()
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ obligation: data })
}

// DELETE ?id – usuwa zobowiązanie; przypisane przelewy wracają do nierozliczonych
export async function DELETE(request: NextRequest) {
  const id = request.nextUrl.searchParams.get('id')
  const g = await requireRowCompanyAccess('tax_obligations', id, { permission: 'finance' })
  if (g.error) return g.error
  if (!isAccountantFor(g.access)) return NextResponse.json({ error: 'Zobowiązania usuwa księgowa' }, { status: 403 })
  const supabase = createServiceRoleClient()
  const { data: pays } = await supabase.from('tax_obligation_payments').select('bank_transaction_id').eq('obligation_id', id!)
  const txIds = (pays ?? []).map(p => p.bank_transaction_id)
  if (txIds.length) {
    await supabase.from('tax_obligation_payments').delete().eq('obligation_id', id!)
    await supabase.from('bank_transactions').update({ matched_amount: 0, status: 'new' }).in('id', txIds).eq('company_id', g.companyId!)
  }
  const { error } = await supabase.from('tax_obligations').delete().eq('id', id!)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ ok: true })
}

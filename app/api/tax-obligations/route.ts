import { accountForPayment } from '@/lib/invoicing/validators'
import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireCompanyAccess, requireRowCompanyAccess } from '@/lib/auth/company-access'
import { isAccountantFor } from '@/lib/tax/access'
import { SIMULATED_ZUS_SEND_ERROR } from '@/lib/zus/param-blockers'
import { saveObligations } from '@/lib/tax/save'
import { deleteObligations } from '@/lib/tax/payments'
import { paymentState } from '@/lib/tax/match'
import { safeErrorStatus, safeErrorText } from '@/lib/security/safe-error'
import { round2 } from '@/lib/utils'
import { withEffectiveDue } from '@/lib/tax/due-dates'
import { bankVisibility } from '@/lib/bank/accountant-visibility'
import { rowsIn } from '@/lib/supabase/fetch-all'

export const dynamic = 'force-dynamic'

const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/
const TYPES = new Set(['VAT', 'PIT', 'PIT4', 'CIT', 'ZUS', 'ZUS_SPOLKA', 'PPK', 'FEE', 'OTHER'])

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
  let q = supabase
    .from('tax_obligations')
    .select('*')
    .eq('company_id', companyId!)
    .order('month', { ascending: false })
    .order('tax_type')
  if (month && MONTH_RE.test(month)) q = q.eq('month', month)
  if (!accountant) q = q.not('sent_at', 'is', null)
  const { data, error } = await q.limit(500)
  if (error)
    return NextResponse.json({ error: safeErrorText(error?.message) }, { status: safeErrorStatus(error?.message) })
  const ids = (data ?? []).map(o => o.id)
  const { data: pays } = ids.length
    ? await rowsIn(ids, part =>
        supabase
          .from('tax_obligation_payments')
          .select(
            'id, obligation_id, bank_transaction_id, amount, payment_date, source, bank_transactions(title, counterparty_name, amount, bank_account_id)',
          )
          .in('obligation_id', part)
          .order('payment_date'),
      )
    : { data: [] }
  const vis = await bankVisibility(companyId!, g.access)
  const obligations = withEffectiveDue(data ?? []).map(o => {
    const payments = (pays ?? [])
      .filter(p => p.obligation_id === o.id)
      .map(p => {
        const tx = p.bank_transactions as unknown as { bank_account_id: string | null } | null
        if (!tx) return p
        const { bank_account_id, ...rest } = tx
        // Rachunek ukryty przed księgową: zostaje kwota i data wpłaty podatku, bez szczegółów operacji
        return { ...p, bank_transactions: vis.sees(bank_account_id) ? rest : null }
      })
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
 * POST { company_id, month, items: [{ tax_type, amount, due_date, account_number?, notes? }], send?: boolean, zus_simulated?: boolean }
 * Księgowa zapisuje kwoty z rozliczenia miesiąca. send=true: zatwierdza i wysyła klientowi
 * (powiadomienie + „do zapłaty” na pulpicie), a potem dopasowuje przelewy z wyciągu.
 */
export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => ({}))
  const companyId: string | undefined = body.company_id
  const g = await requireCompanyAccess(companyId, { permission: 'finance', write: true })
  if (g.error) return g.error
  if (!isAccountantFor(g.access))
    return NextResponse.json({ error: 'Kwoty podatków wpisuje i wysyła księgowa' }, { status: 403 })
  const month: string = body.month ?? ''
  if (!MONTH_RE.test(month)) return apiError(400, 'invalid_period')
  const items: Item[] = Array.isArray(body.items) ? body.items : []
  const send = body.send === true
  if (send && body.zus_simulated === true && items.some(i => i.tax_type === 'ZUS'))
    return NextResponse.json({ error: SIMULATED_ZUS_SEND_ERROR }, { status: 422 })
  const clean = []
  for (const it of items) {
    if (!TYPES.has(it.tax_type)) return NextResponse.json({ error: `Nieznany typ: ${it.tax_type}` }, { status: 400 })
    const amount = round2(
      Number(
        String(it.amount ?? '')
          .replace(/\s/g, '')
          .replace(',', '.'),
      ),
    )
    if (!Number.isFinite(amount) || amount < 0)
      return NextResponse.json({ error: `Nieprawidłowa kwota ${it.tax_type}` }, { status: 400 })
    if (it.due_date && !DATE_RE.test(it.due_date))
      return NextResponse.json({ error: `Nieprawidłowy termin ${it.tax_type}` }, { status: 400 })
    clean.push({
      tax_type: it.tax_type,
      amount,
      due_date: it.due_date || null,
      account_number: accountForPayment(it.account_number),
      notes: it.notes ? String(it.notes).slice(0, 1000) : null,
    })
  }
  if (!clean.length) return NextResponse.json({ error: 'Wpisz co najmniej jedną kwotę' }, { status: 400 })

  const r = await saveObligations({ companyId: companyId!, month, items: clean, send, userId: g.access.user.id })
  if ('error' in r) return NextResponse.json({ error: r.error }, { status: 500 })
  const { saved, matched } = r
  return NextResponse.json({ ok: true, saved: saved.length, sent: send, matched })
}

// PATCH { id, status?, paid_amount?, paid_at? } – ręczna zmiana zapłaty (np. zapłata spoza wyciągu)
export async function PATCH(request: NextRequest) {
  const body = await request.json().catch(() => ({}))
  const g = await requireRowCompanyAccess('tax_obligations', body?.id, { permission: 'finance', write: true })
  if (g.error) return g.error
  if (!isAccountantFor(g.access))
    return NextResponse.json({ error: 'Zapłatę ręcznie oznacza księgowa' }, { status: 403 })
  const { id, status, paid_amount, paid_at } = body
  const update: Record<string, unknown> = { updated_at: new Date().toISOString() }
  if (status && ['pending', 'paid', 'overdue', 'partially_paid'].includes(status)) update.status = status
  if (paid_amount !== undefined && Number.isFinite(Number(paid_amount)))
    update.paid_amount = round2(Number(paid_amount))
  // Data zapłaty: RRRR-MM-DD albo pełna data i godzina (przegląd 15.12, E15)
  if (paid_at) {
    if (typeof paid_at !== 'string' || !/^\d{4}-\d{2}-\d{2}/.test(paid_at) || !Number.isFinite(Date.parse(paid_at)))
      return NextResponse.json({ error: 'Nieprawidłowa data zapłaty' }, { status: 400 })
    update.paid_at = paid_at.slice(0, 40)
  }
  const supabase = createServiceRoleClient()
  const { data, error } = await supabase.from('tax_obligations').update(update).eq('id', id).select().single()
  if (error)
    return NextResponse.json({ error: safeErrorText(error?.message) }, { status: safeErrorStatus(error?.message) })
  return NextResponse.json({ obligation: data })
}

// DELETE ?id – usuwa zobowiązanie; przypisane przelewy wracają do nierozliczonych
export async function DELETE(request: NextRequest) {
  const id = request.nextUrl.searchParams.get('id')
  const g = await requireRowCompanyAccess('tax_obligations', id, { permission: 'finance', write: true })
  if (g.error) return g.error
  if (!isAccountantFor(g.access)) return NextResponse.json({ error: 'Zobowiązania usuwa księgowa' }, { status: 403 })
  const error = await deleteObligations(g.companyId!, [id!])
  if (error)
    return NextResponse.json({ error: safeErrorText(error?.message) }, { status: safeErrorStatus(error?.message) })
  return NextResponse.json({ ok: true })
}

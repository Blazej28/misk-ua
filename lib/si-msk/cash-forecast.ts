import { leftToPay } from '@/lib/invoicing/due'
import { tool } from 'ai'
import { bankVisibility, filterTxQuery, type BankVisibility } from '@/lib/bank/accountant-visibility'
import { z } from 'zod'
import type { SupabaseClient } from '@supabase/supabase-js'
import { CASH_CURRENCY, REMINDER_TZ } from '@/lib/si-msk/assistant-actions-texts'
import { localParts } from '@/lib/si-msk/reminders-core'
import {
  addDays,
  forecast,
  forecastText,
  monthlyAverage,
  type CashInput,
  type CashItem,
} from '@/lib/si-msk/cash-forecast-core'
import { allRows } from '@/lib/supabase/fetch-all'
import { withEffectiveDue } from '@/lib/tax/due-dates'

/**
 * Etap 6 MiSKi: „ile będę mieć pieniędzy za miesiąc?” – prognoza gotówki na 30/60/90 dni z danych firmy.
 * Tylko odczyt, tylko sekcje widoczne dla osoby (rachunki = finanse, należności = sprzedaż, zakupy = dokumenty).
 * Plik identyczny w PL, SK i UA (waluta z assistant-actions-texts.ts).
 */

const num = (v: unknown) => {
  const n = Number(v)
  return Number.isFinite(n) ? n : 0
}

async function startBalance(
  db: SupabaseClient,
  companyId: string,
  vis: BankVisibility,
): Promise<{ amount: number; note: string; other: string[] }> {
  let accs = await db
    .from('company_bank_accounts')
    .select('id, currency, opening_balance, opening_balance_date')
    .eq('company_id', companyId)
  if (accs.error)
    accs = (await db.from('company_bank_accounts').select('id, currency').eq('company_id', companyId)) as typeof accs
  // Księgowa liczy tylko z rachunków, które właściciel jej udostępnił
  const accounts = (
    (accs.data ?? []) as {
      id: string
      currency: string | null
      opening_balance?: number | null
      opening_balance_date?: string | null
    }[]
  ).filter(a => vis.sees(a.id))
  const bal = await db
    .from('bank_connection_accounts')
    .select('bank_account_id, balance_amount, balance_currency, balance_at')
    .eq('company_id', companyId)
  const fromBank = new Map<string, { amount: number; at: string }>()
  for (const b of (bal.error ? [] : (bal.data ?? [])) as {
    bank_account_id: string | null
    balance_amount: number | null
    balance_at: string | null
  }[]) {
    if (!b.bank_account_id || b.balance_amount == null || !b.balance_at) continue
    const prev = fromBank.get(b.bank_account_id)
    if (!prev || prev.at < b.balance_at)
      fromBank.set(b.bank_account_id, { amount: num(b.balance_amount), at: b.balance_at })
  }
  const need = accounts
    .filter(a => (a.currency || CASH_CURRENCY) === CASH_CURRENCY && !fromBank.has(a.id))
    .map(a => a.id)
  const sums = new Map<string, number>()
  if (need.length) {
    const { data } = await allRows(
      db.from('bank_transactions').select('bank_account_id, booking_date, amount').in('bank_account_id', need),
    )
    const open = new Map(accounts.map(a => [a.id, a.opening_balance_date ?? null]))
    for (const t of (data ?? []) as { bank_account_id: string; booking_date: string; amount: number }[]) {
      const od = open.get(t.bank_account_id)
      if (od && t.booking_date <= od) continue
      sums.set(t.bank_account_id, (sums.get(t.bank_account_id) ?? 0) + num(t.amount))
    }
  }
  let amount = 0
  let bankN = 0
  let calcN = 0
  const other: string[] = []
  for (const a of accounts) {
    const cur = a.currency || CASH_CURRENCY
    if (cur !== CASH_CURRENCY) {
      other.push(cur)
      continue
    }
    const b = fromBank.get(a.id)
    if (b) {
      amount += b.amount
      bankN++
    } else if (sums.has(a.id) || a.opening_balance != null) {
      amount += num(a.opening_balance) + (sums.get(a.id) ?? 0)
      calcN++
    }
  }
  const note =
    !bankN && !calcN
      ? 'brak rachunków z saldem w MiSK (przyjęto 0)'
      : [bankN && `${bankN} rach. z saldem z banku`, calcN && `${calcN} rach. wyliczone z wyciągów`]
          .filter(Boolean)
          .join(', ')
  return { amount: Math.round(amount * 100) / 100, note, other: [...new Set(other)] }
}

export async function buildCashInput(
  db: SupabaseClient,
  o: { companyId: string; sections: readonly string[]; role?: string | null },
  now = new Date(),
): Promise<{ input: CashInput; notes: string[] }> {
  const vis = await bankVisibility(o.companyId, { role: o.role ?? null })
  const today = localParts(now, REMINDER_TZ).date
  const until = addDays(today, 90)
  const yearAgo = addDays(today, -365)
  const ago90 = addDays(today, -90)
  const notes: string[] = []
  const [start, sales, purchases, taxes, recent] = await Promise.all([
    startBalance(db, o.companyId, vis),
    o.sections.includes('sales')
      ? allRows(
          db
            .from('sales_invoices')
            .select('number, buyer_name, gross_total, corrections_total, paid_amount, currency, due_date')
            .eq('company_id', o.companyId)
            .eq('status', 'issued')
            .neq('payment_status', 'paid'),
        )
      : null,
    o.sections.includes('costs')
      ? allRows(
          db
            .from('ksef_imported_invoices')
            .select('invoice_number, seller_name, gross_amount, paid_amount, currency, due_date')
            .eq('company_id', o.companyId)
            .eq('subject_type', 'Subject2')
            .not('review_status', 'in', '(hidden,rejected)')
            .neq('payment_status', 'paid')
            .gte('issue_date', yearAgo)
            .or(`due_date.is.null,due_date.lte.${until}`),
        )
      : null,
    db
      .from('tax_obligations')
      .select('tax_type, month, amount, paid_amount, due_date')
      .eq('company_id', o.companyId)
      .not('sent_at', 'is', null)
      .in('status', ['pending', 'overdue', 'partially_paid'])
      .limit(200),
    allRows(
      filterTxQuery(
        db
          .from('bank_transactions')
          .select('amount, currency, status')
          .eq('company_id', o.companyId)
          .eq('status', 'new')
          .gte('booking_date', ago90),
        vis,
      ),
    ),
  ])
  if (start.other.length) notes.push(`Rachunki w innych walutach (${start.other.join(', ')}) pominięte.`)
  if (!sales) notes.push('Brak dostępu do sprzedaży – należności pominięte.')
  if (!purchases) notes.push('Brak dostępu do dokumentów – zakupy do zapłaty pominięte.')
  const left = (gross: unknown, paid: unknown) => Math.round((num(gross) - num(paid)) * 100) / 100
  const base = (c: unknown) => !c || c === CASH_CURRENCY
  const receivables: CashItem[] = ((sales?.data ?? []) as Record<string, unknown>[])
    .filter(r => base(r.currency))
    .map(r => ({
      date: (r.due_date as string | null) ?? null,
      amount: leftToPay(r),
      label: `${r.number} ${r.buyer_name ?? ''}`.trim(),
    }))
    .filter(r => r.amount > 0.009)
  const payables: CashItem[] = ((purchases?.data ?? []) as Record<string, unknown>[])
    .filter(r => base(r.currency))
    .map(r => ({
      date: (r.due_date as string | null) ?? null,
      amount: leftToPay(r),
      label: `${r.seller_name ?? ''} ${r.invoice_number ?? ''}`.trim(),
    }))
    .filter(r => r.amount > 0.009)
  const taxItems: CashItem[] = withEffectiveDue(taxes.error ? [] : taxes.data)
    .map(t => ({
      date: (t.due_date as string | null) ?? null,
      amount: left(t.amount, t.paid_amount),
      label: `${t.tax_type} ${t.month ?? ''}`.trim(),
    }))
    .filter(t => t.amount > 0.009 && (!t.date || t.date <= until))
  const rec = ((recent.error ? [] : recent.data) ?? []).filter(t => base(t.currency)).map(t => num(t.amount))
  return {
    input: {
      today,
      start: start.amount,
      startNote: start.note,
      receivables,
      payables,
      taxes: taxItems,
      monthlyFixedOut: monthlyAverage(rec.filter(a => a < 0)),
      monthlyOtherIn: monthlyAverage(rec.filter(a => a > 0)),
    },
    notes,
  }
}

export async function cashForecastText(
  db: SupabaseClient,
  o: { companyId: string; sections: readonly string[]; role?: string | null },
  now = new Date(),
): Promise<string> {
  const { input, notes } = await buildCashInput(db, o, now)
  return forecastText(input, forecast(input), CASH_CURRENCY, notes)
}

/** Jedna linijka do porannego briefu. */
export async function cashForecastLine(
  db: SupabaseClient,
  o: { companyId: string; sections: readonly string[]; role?: string | null },
  now = new Date(),
): Promise<string> {
  const { input } = await buildCashInput(db, o, now)
  const [h] = forecast(input, [30])
  return `Gotówka za 30 dni: ${Math.round(h.endCautious)}–${Math.round(h.endOptimistic)} ${CASH_CURRENCY}, najniżej ${Math.round(h.low.amount)} ${CASH_CURRENCY} dnia ${h.low.date}${h.low.amount < 0 ? ' (BRAK GOTÓWKI)' : ''}.`
}

export function cashForecastTool(o: {
  supabase: SupabaseClient
  companyId: string
  sections: readonly string[]
  role?: string | null
}) {
  return tool({
    description:
      'Prognoza gotówki firmy na 30, 60 i 90 dni: saldo rachunków + należności w terminach − zakupy do zapłaty − podatki i składki − stałe wydatki (średnia z 3 mies.). ' +
      'Dwa warianty: ostrożny (zaległe należności nie wpłyną) i optymistyczny. Użyj przy „ile będę mieć pieniędzy za miesiąc”, „czy starczy na ZUS / wypłaty”, „prognoza gotówki”, „płynność”. ' +
      'Odpowiedz krótko: saldo za 30 dni jako zakres, najniższy punkt z datą i jedna rada. To szacunek – powiedz to.',
    inputSchema: z.object({
      dni: z.number().int().min(7).max(90).optional().nullable().describe('Gdy pytanie dotyczy konkretnego okresu'),
    }),
    execute: async ({ dni }) => {
      const { input, notes } = await buildCashInput(o.supabase, o)
      const hs = dni && ![30, 60, 90].includes(dni) ? [dni, 30, 60, 90].sort((a, b) => a - b) : [30, 60, 90]
      return forecastText(input, forecast(input, hs), CASH_CURRENCY, notes)
    },
  })
}

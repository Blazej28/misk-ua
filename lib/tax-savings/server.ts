import { createServiceRoleClient } from '@/lib/supabase/server'
import { allRows } from '@/lib/supabase/fetch-all'
import { bankVisibility, filterTxQuery } from '@/lib/bank/accountant-visibility'
import { isUncovered, type CoverageTx } from '@/lib/bank/coverage'
import { loadJpkSettings } from '@/lib/jpk/jpk-service'
import { buildKpirBook } from '@/lib/kpir/book'
import { zusVariantInMonth } from '@/lib/kpir/settlement'
import type { ZusVariant } from '@/lib/settlement/zus'
import { analyzeCompanyTaxForm } from '@/lib/tax-form-review/analyze'
import { isLegalForm, type LegalForm } from '@/lib/tax-forms'
import { round2 } from '@/lib/utils'
import { loadBadDebts } from '@/lib/vat/bad-debts-server'
import type { SavingsFacts } from './core'
import { todayInCountry } from '@/lib/today'

export interface SavingsQuery {
  companyId: string
  /** rola osoby (null = superadmin): księgowa widzi tylko udostępnione jej rachunki */
  role: string | null
  /** czy osoba ma dostęp do wyciągów bankowych */
  bank: boolean
  /** czy osoba widzi dokumenty kosztowe */
  costs: boolean
  revenue?: number | null
  costsForecast?: number | null
}

/** Wydatki z rachunków firmy bez faktury – te same zasady co filtr „Bez pokrycia” w Wyciągach bankowych. */
async function loadUncovered(q: SavingsQuery, from: string): Promise<SavingsFacts['uncovered']> {
  const vis = await bankVisibility(q.companyId, { role: q.role })
  const { data, error } = await allRows(
    filterTxQuery(
      createServiceRoleClient()
        .from('bank_transactions')
        .select('id, amount, matched_amount, status, title, counterparty_name, currency')
        .eq('company_id', q.companyId)
        .eq('status', 'new')
        .lt('amount', 0)
        .gte('booking_date', from)
        .is('prepaid_account_id', null)
        .is('financing_id', null)
        .or('transfer_kind.is.null,transfer_kind.eq.none'),
      vis,
    ),
  )
  if (error) throw new Error(error.message)
  const rows = (data as (CoverageTx & { currency: string | null })[])
    .filter(t => (t.currency || 'UAH') === 'UAH')
    .map(t => ({ ...t, amount: Number(t.amount), matched_amount: Number(t.matched_amount) }))
    .filter(isUncovered)
  return groupUncovered(rows)
}

export function groupUncovered(rows: CoverageTx[]): NonNullable<SavingsFacts['uncovered']> {
  const by = new Map<string, number>()
  let sum = 0
  for (const t of rows) {
    const left = Math.abs(t.amount) - t.matched_amount
    sum += left
    const name = (t.counterparty_name ?? '').trim().slice(0, 40)
    if (name) by.set(name, (by.get(name) ?? 0) + left)
  }
  return {
    count: rows.length,
    sum: round2(sum),
    top: [...by]
      .map(([name, s]) => ({ name, sum: round2(s) }))
      .sort((a, b) => b.sum - a.sum)
      .slice(0, 3),
  }
}

/** Dane firmy do „Jak mogę płacić mniej podatków?”. Tylko odczyt. null = firmy nie ma. */
export async function loadSavingsFacts(q: SavingsQuery, now = new Date()): Promise<SavingsFacts | null> {
  const analysis = await analyzeCompanyTaxForm(
    q.companyId,
    { revenue: q.revenue ?? null, costs: q.costsForecast ?? null },
    now,
  )
  if (!analysis) return null
  const db = createServiceRoleClient()
  const today = todayInCountry(now)
  const year = now.getFullYear()
  const legalForm = isLegalForm(analysis.company.legalForm) ? (analysis.company.legalForm as LegalForm) : null
  const vatPayer = analysis.raw.vat_payer !== false
  // Dodatkowe dane: brak jednej części nie blokuje reszty odpowiedzi
  const part = async <T>(name: string, run: () => Promise<T>): Promise<T | null> => {
    try {
      return await run()
    } catch (e) {
      console.error('[tax-savings]', name, e instanceof Error ? e.message : e)
      return null
    }
  }
  const [zus, uncovered, drafts, cars, employees, badDebts] = await Promise.all([
    legalForm === 'jdg' || legalForm === null
      ? part('zus', async () => {
          const book = await buildKpirBook(q.companyId, year)
          const s = book.settings
          const variant = (s.zus_variant as ZusVariant) || 'duzy'
          return {
            variant: zusVariantInMonth(variant, year, now.getMonth() + 1, book.businessStart ?? null) ?? variant,
            sickness: !!s.zus_sickness,
            baseOverride: s.zus_base_override,
          }
        })
      : null,
    q.bank ? part('bank', () => loadUncovered(q, `${year - 1}${today.slice(4)}`)) : null,
    q.costs
      ? part('drafts', async () => {
          const { count, error } = await db
            .from('ksef_imported_invoices')
            .select('id', { count: 'exact', head: true })
            .eq('company_id', q.companyId)
            .eq('subject_type', 'Subject2')
            .eq('photo_review_status', 'pending')
          if (error) throw new Error(error.message)
          return count ?? 0
        })
      : null,
    part('cars', async () => {
      const { data, error } = await db
        .from('vehicles')
        .select('registration, usage_kind, vat_class, vat26_date')
        .eq('company_id', q.companyId)
        .is('archived_at', null)
      if (error) throw new Error(error.message)
      return data ?? []
    }),
    part('employees', async () => {
      const { count, error } = await db
        .from('employees')
        .select('id', { count: 'exact', head: true })
        .eq('company_id', q.companyId)
        .eq('status', 'active')
        .eq('contract_type', 'employment_contract')
      if (error) throw new Error(error.message)
      return count ?? 0
    }),
    vatPayer
      ? part('badDebts', async () => {
          const quarterly = (await loadJpkSettings(q.companyId)).jpk_period === 'K'
          const { sales } = await loadBadDebts(q.companyId, today.slice(0, 7), { quarterly, earlier: true })
          const open = sales.filter(r => r.stage === 'relief' && !r.approvedId)
          return { count: open.length, vat: round2(open.reduce((s, r) => s + Math.abs(Number(r.vat) || 0), 0)) }
        })
      : null,
  ])
  const codes = Array.isArray(analysis.raw.pkd_codes) ? analysis.raw.pkd_codes : []
  return {
    today,
    legalForm,
    taxForm: analysis.company.taxForm,
    ryczaltRateKnown: analysis.result.input.ryczaltRate != null,
    pkd: [
      analysis.company.pkd,
      ...codes.map(c => (typeof c === 'string' ? c : (c as { code?: unknown } | null)?.code)),
    ].filter((c): c is string => typeof c === 'string' && !!c),
    vatPayer,
    result: analysis.result,
    months: analysis.dataSource.months,
    soleZoo: analysis.soleZoo,
    zus,
    uncovered,
    drafts,
    carsHalfVat: (cars ?? [])
      .filter(c => c.usage_kind === 'company' && c.vat_class === 'passenger' && !c.vat26_date)
      .map(c => String(c.registration)),
    privateCars: (cars ?? []).filter(c => c.usage_kind === 'private').length,
    employees,
    badDebts,
  }
}

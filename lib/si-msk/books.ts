import { APP_LOCALE } from '@/lib/country'
import type { SupabaseClient } from '@supabase/supabase-js'
import { escapeData } from './scope'
import { allRows } from '@/lib/supabase/fetch-all'

/**
 * Dane księgowe firmy dla MiSKi (sekcja „taxes”, czyli uprawnienie do finansów):
 * KPiR / ryczałt i zaliczki PIT, pełna księgowość (wynik, rozrachunki, CIT), środki trwałe, terminy.
 * Tylko sumy i terminy – bez list kontrahentów i bez danych osobowych.
 * Każda funkcja zwraca linie tekstu; brak tabel (skrypt SQL nieuruchomiony) opisuje słowami zamiast rzucać błąd.
 */

const pln = (n: number) =>
  `${(Math.round(n * 100) / 100).toLocaleString(APP_LOCALE, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} грн`
const MONTHS = [
  'січень',
  'лютий',
  'березень',
  'квітень',
  'травень',
  'червень',
  'липень',
  'серпень',
  'вересень',
  'жовтень',
  'листопад',
  'грудень',
]
const NOT_READY =
  'moduł nie jest jeszcze uruchomiony w bazie (administrator musi uruchomić skrypt SQL) – brak zapisanych danych'

export interface BooksCompany {
  tax_form: string | null
  legal_form: string | null
  vat_payer: boolean | null
  accounting_records: string | null
  ryczalt_rate?: number | string | null
}

const TAX_FORM_LABELS: Record<string, string> = {
  skala: 'zasady ogólne (skala 12% / 32%)',
  liniowy: 'podatek liniowy 19%',
  ryczalt: 'ryczałt od przychodów ewidencjonowanych',
  karta: 'karta podatkowa',
  cit_19: 'CIT 19%',
  cit_9: 'CIT 9% (mały podatnik)',
  estonski_cit: 'estoński CIT',
}
const RECORDS_LABELS: Record<string, string> = {
  pelna_ksiegowosc: 'pełna księgowość (księgi rachunkowe)',
  kpir: 'KPiR',
  ewidencja_przychodow: 'ewidencja przychodów (ryczałt)',
}
const LEGAL_FORM_LABELS: Record<string, string> = {
  jdg: 'jednoosobowa działalność gospodarcza',
  spolka_zoo: 'spółka z o.o.',
  spolka_akcyjna: 'spółka akcyjna',
  prosta_spolka_akcyjna: 'prosta spółka akcyjna',
  spolka_jawna: 'spółka jawna',
  spolka_partnerska: 'spółka partnerska',
  spolka_komandytowa: 'spółka komandytowa',
  spolka_komandytowo_akcyjna: 'spółka komandytowo-akcyjna',
  spolka_cywilna: 'spółka cywilna',
}

export function profileLines(c: BooksCompany): string[] {
  return [
    `Forma prawna: ${escapeData(LEGAL_FORM_LABELS[c.legal_form ?? ''] ?? c.legal_form ?? 'nie podano')}`,
    `Forma opodatkowania: ${escapeData(TAX_FORM_LABELS[c.tax_form ?? ''] ?? c.tax_form ?? 'nie podano')}`,
    `VAT: ${c.vat_payer === false ? 'zwolniony z VAT' : 'czynny podatnik VAT'}`,
    `Ewidencja: ${escapeData(RECORDS_LABELS[c.accounting_records ?? ''] ?? c.accounting_records ?? 'nie podano')}`,
  ]
}

/** KPiR / ewidencja ryczałtu i zaliczki PIT za bieżący rok. */
export async function pitLines(
  companyId: string,
  today: string,
): Promise<{ lines: string[]; quarterly: boolean } | null> {
  const { buildKpirBook } = await import('@/lib/kpir/book')
  const { computePitYear, pitFormOf } = await import('@/lib/kpir/settlement')
  const year = Number(today.slice(0, 4))
  const curMonth = Number(today.slice(5, 7))
  const book = await buildKpirBook(companyId, year)
  if (!pitFormOf(book.company.tax_form)) return null
  const pit = computePitYear(book)
  const quarterly = book.settings.settlement_period === 'quarterly'
  const ytd = pit.months.filter(m => m.month <= curMonth)
  const sum = (k: 'revenue' | 'costs' | 'income') => ytd.reduce((s, m) => s + m[k], 0)
  const isRyczalt = book.company.tax_form === 'ryczalt'
  const out: string[] = []
  if (!book.ready) out.push(`Uwaga: ${NOT_READY}; liczby poniżej policzone wprost z faktur i dokumentów.`)
  out.push(
    isRyczalt
      ? `Ewidencja przychodów ${year} (od stycznia do dziś): przychód ${pln(sum('revenue'))}`
      : `KPiR ${year} (od stycznia do dziś): przychód ${pln(sum('revenue'))}, koszty ${pln(sum('costs'))}, dochód ${pln(sum('income'))}`,
  )
  const last = ytd.at(-1)
  if (last)
    out.push(
      `Bieżący miesiąc (${MONTHS[last.month - 1]}, niepełny): przychód ${pln(last.revenue)}${isRyczalt ? '' : `, koszty ${pln(last.costs)}`}`,
    )
  out.push(
    `Zaliczki ${quarterly ? 'kwartalne' : 'miesięczne'}, ZUS społeczny właściciela ${pln(pit.months[0]?.social ?? 0)} / mies.`,
  )
  // zamknięte okresy (do poprzedniego miesiąca), ostatnie 3
  const closed = pit.periods.filter(p => p.month < curMonth).slice(-3)
  for (const p of closed) {
    const label = quarterly ? `${Math.ceil(p.month / 3)}. kwartał` : MONTHS[p.month - 1]
    const due =
      p.month === 12 ? `do 30.04.${year + 1} w zeznaniu` : `do 20.${String(p.month + 1).padStart(2, '0')}.${year}`
    out.push(
      `- zaliczka ${isRyczalt ? 'ryczałtu' : 'PIT'} za ${label}: ${pln(p.advance)} (${due}; narastająco podatek ${pln(p.taxCum)})`,
    )
  }
  const health = ytd.at(-1)?.health
  if (health != null) out.push(`Składka zdrowotna za bieżący miesiąc: ok. ${pln(health)}`)
  if (book.warnings.length)
    out.push(
      `Uwagi z księgi: ${book.warnings
        .slice(0, 3)
        .map(w => escapeData(w))
        .join('; ')}`,
    )
  out.push(
    'Szczegóły: Księgowość → KPiR i ewidencja ryczałtu → Zaliczki PIT (kwoty orientacyjne do potwierdzenia przez księgową).',
  )
  return { lines: out, quarterly }
}

/** Pełna księgowość: wynik, należności i zobowiązania, CIT. */
export async function glLines(
  supabase: SupabaseClient,
  companyId: string,
  today: string,
): Promise<{ lines: string[]; citQuarterly: boolean } | null> {
  const { loadAccounts, loadLines, statements } = await import('@/lib/gl/ledger')
  const { accounts, ready } = await loadAccounts(companyId)
  if (!ready) return { lines: [`Pełna księgowość: ${NOT_READY}`], citQuarterly: false }
  if (!accounts.length) return null
  const year = Number(today.slice(0, 4))
  const lines = await loadLines(companyId, year, { to: today })
  const out: string[] = []
  const posted = lines.filter(l => l.journal !== 'ZAM')
  const st = statements(posted, accounts, today)
  out.push(
    `Wynik ${year} z zaksięgowanych dekretów (do dziś): przychody ${pln(st.revenue)}, koszty ${pln(st.costs)}, wynik brutto ${pln(st.grossResult)}`,
  )
  out.push(`Suma bilansowa: aktywa ${pln(st.assets)}, pasywa ${pln(st.liabilities)}`)
  if (st.unmapped.length) out.push(`Konta bez przypisanej pozycji bilansu/RZiS: ${st.unmapped.length}`)

  const { count: buffer } = await supabase
    .from('gl_entries')
    .select('id', { count: 'exact', head: true })
    .eq('company_id', companyId)
    .eq('status', 'buffer')
  if (buffer) out.push(`Dekrety w buforze (niezaksięgowane): ${buffer}`)

  // rozrachunki
  const { synthetic } = await import('@/lib/gl/chart')
  const { settlementItems, partySummaries } = await import('@/lib/gl/settlements')
  const acc = new Set(accounts.filter(a => a.settlement).map(a => a.number))
  const sLines = lines.filter(l => acc.has(l.account_number) || acc.has(synthetic(l.account_number)))
  const open = settlementItems(sLines, today).filter(i => i.remaining > 0.004)
  const parties = partySummaries(open)
  const tot = parties.reduce(
    (s, p) => ({
      r: s.r + p.receivable,
      p: s.p + p.payable,
      or: s.or + p.overdueReceivable,
      op: s.op + p.overduePayable,
    }),
    { r: 0, p: 0, or: 0, op: 0 },
  )
  out.push(
    `Rozrachunki na dziś: należności ${pln(tot.r)} (po terminie ${pln(tot.or)}), zobowiązania ${pln(tot.p)} (po terminie ${pln(tot.op)}), kontrahentów z otwartymi pozycjami: ${parties.length}`,
  )
  const old = open.filter(i => i.direction === 1 && i.daysOverdue > 90).length
  if (old)
    out.push(
      `Należności przeterminowane ponad 90 dni: ${old} dok. (można wysłać wezwanie lub notę odsetkową w Rozrachunkach)`,
    )

  // CIT
  const { computeCit, DEFAULT_CIT, monthlyPl } = await import('@/lib/gl/cit')
  const [{ data: s, error: se }, { data: adj, error: ae }, { data: flags, error: fe }] = await Promise.all([
    supabase.from('cit_settings').select('*').eq('company_id', companyId).eq('year', year).maybeSingle(),
    supabase.from('cit_adjustments').select('*').eq('company_id', companyId).eq('year', year),
    allRows(supabase.from('gl_accounts').select('number, tax_flag').eq('company_id', companyId)),
  ])
  const settings: import('@/lib/gl/cit').CitSettings =
    !se && s
      ? {
          rate: Number(s.rate) === 9 ? 9 : 19,
          method: s.method === 'quarterly' || s.method === 'simplified' ? s.method : 'monthly',
          simplified_tax: s.simplified_tax == null ? null : Number(s.simplified_tax),
          loss_deduction: Number(s.loss_deduction) || 0,
          estonian: !!s.estonian,
        }
      : DEFAULT_CIT
  const taxFlags: Record<string, 'nkup' | 'npnp' | null> = {}
  for (const f of (fe ? [] : flags) ?? []) if (f.tax_flag) taxFlags[f.number] = f.tax_flag
  const { depreciationCitAdjustments } = await import('@/lib/gl/depreciation-cit')
  const adjustments = [
    ...((ae ? [] : adj) ?? []).map(a => ({ ...a, amount: Number(a.amount) })),
    ...(await depreciationCitAdjustments(companyId, year)),
  ]
  const cit = computeCit(monthlyPl(lines, accounts, taxFlags), adjustments, settings, settings.loss_deduction)
  if (settings.estonian)
    out.push('CIT: estoński CIT (ryczałt od dochodów spółek) – podatek przy wypłacie zysku, bez zaliczek miesięcznych.')
  else {
    out.push(
      `CIT ${year} (stawka ${settings.rate}%, zaliczki ${settings.method === 'quarterly' ? 'kwartalne' : settings.method === 'simplified' ? 'uproszczone' : 'miesięczne'}): dochód podatkowy ${pln(cit.annual.income)}, podatek narastająco ${pln(cit.annual.tax)}, wpłacone/naliczone zaliczki ${pln(cit.annual.advances)}`,
    )
    const curMonth = Number(today.slice(5, 7))
    const prev = cit.months.find(m => m.month === curMonth - 1)
    if (prev)
      out.push(
        `- zaliczka CIT za ${MONTHS[prev.month - 1]}: ${pln(prev.advance)} (do 20.${String(curMonth).padStart(2, '0')}.${year})`,
      )
  }
  if (se) out.push('Ustawienia CIT nie są jeszcze zapisane (liczone wg domyślnych: 19%, miesięcznie).')
  out.push('Szczegóły: Księgowość → Pełna księgowość / Rozrachunki i windykacja / Sprawozdania, CIT, zamknięcie roku.')
  return { lines: out, citQuarterly: settings.method === 'quarterly' }
}

/** Środki trwałe: liczba, wartość, amortyzacja w roku. */
export async function assetLines(today: string, companyId: string): Promise<string[] | null> {
  const { loadAssets, assetsYear, isDepreciable } = await import('@/lib/assets/server')
  const { assets, ready } = await loadAssets(companyId)
  if (!ready) return [`Środki trwałe: ${NOT_READY}`]
  if (!assets.length) return ['Środki trwałe i wyposażenie: brak w ewidencji']
  const year = Number(today.slice(0, 4))
  const active = assets.filter(a => !a.liquidation_date)
  const rows = assetsYear(active.filter(isDepreciable), year)
  const equipment = active.filter(a => a.kind === 'wyp')
  const sum = (k: 'valueEnd' | 'yearAmount' | 'netEnd') => rows.reduce((s, r) => s + r[k], 0)
  return [
    `Środki trwałe i WNiP w użytkowaniu: ${rows.length}, wartość początkowa ${pln(sum('valueEnd'))}, wartość netto na koniec roku ${pln(sum('netEnd'))}`,
    `Amortyzacja ${year}: ${pln(sum('yearAmount'))} (Księgowość → Środki trwałe i wyposażenie)`,
    `Wyposażenie w użytkowaniu (ewidencja wyposażenia): ${equipment.length}, wartość ${pln(equipment.reduce((s, a) => s + a.initial_value, 0))}`,
  ]
}

/** Najbliższe terminy podatkowe i ZUS tej firmy (45 dni). */
export async function deadlineLines(
  supabase: SupabaseClient,
  companyId: string,
  companyName: string,
  c: BooksCompany,
  today: string,
  opts: { citQuarterly: boolean },
): Promise<string[]> {
  const { deadlinesFor } = await import('@/lib/tax/deadlines')
  const { count: staff } = await supabase
    .from('employees')
    .select('id', { count: 'exact', head: true })
    .eq('company_id', companyId)
  const to = new Date(Date.parse(today) + 45 * 86400000).toISOString().slice(0, 10)
  const items = deadlinesFor(
    {
      id: companyId,
      name: companyName,
      legal_form: c.legal_form,
      tax_form: c.tax_form,
      ryczalt_rate: c.ryczalt_rate,
      vat_payer: c.vat_payer !== false,
      hasEmployees: (staff ?? 0) > 0,
      citQuarterly: opts.citQuarterly,
    },
    today,
    to,
  )
  if (!items.length) return ['Brak terminów w najbliższych 45 dniach']
  return items
    .slice(0, 15)
    .map(
      d =>
        `- ${d.date}: ${escapeData(d.label)}${d.period ? ` za ${escapeData(d.period)}` : ''}${d.date !== d.nominal ? ' (przesunięty z dnia wolnego)' : ''}`,
    )
}

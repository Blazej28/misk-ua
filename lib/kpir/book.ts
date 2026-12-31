import { isHomeCurrency } from '@/lib/invoicing/home-currency'
import { partCostShare, readCarSplit, scaleParts } from '@/lib/vehicles/car-split'
import { ensureKsefExchangeRatesQuietly } from '@/lib/ksef/exchange-rates'
import { fetchAll, allRows } from '@/lib/supabase/fetch-all'
import { loadCashReports } from '@/lib/cash-register/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { cleanNip } from '@/lib/invoicing/validators'
import { isMissingTable } from '@/lib/db-missing'
import { loadAssets, monthlyDepreciation } from '@/lib/assets/server'
import { outsideKsef } from '@/lib/invoicing/misk-delivery-core'
import { round2 } from '@/lib/utils'
import { loadPayrollCosts } from '@/lib/hr/payroll-cost'
import { purchaseCost } from './purchase-cost'
import { RECEIPT_ROW_NOTE, receiptsWaitingText, receiptWaits } from './receipt'
import { advancesValue } from '@/lib/invoicing/advances-core'
import { missingDeliveryRateText, missingDeliveryText, paidOrders } from '@/lib/invoicing/delivered-orders'
import { loadTaxFormYears } from '@/lib/tax-form-years/server'
import { formForYear, type TaxFormYear } from '@/lib/tax-form-years/core'
import { isRyczaltKind, splitBookRevenue, type RelatedPartyRow } from '@/lib/ryczalt/book-split'
import {
  RYCZALT_RELATED_FROM_YEAR,
  isRyczaltSubject,
  type RyczaltPart,
  type RyczaltProposal,
  type RyczaltRevenueKind,
  type RyczaltSplitResult,
  type RyczaltSubject,
  type StoredDecision,
} from '@/lib/ryczalt/pkt4'
import { correctionDateNote, saleRevenueDate } from '@/lib/ryczalt/revenue-date'
import { revenueDay } from '@/lib/closing/tax-dates'
import { isCorrectionKind } from '@/lib/invoicing/kinds'
import { revenueWindow } from '@/lib/closing/revenue-window'

/**
 * Podatkowa księga przychodów i rozchodów (KPiR) oraz ewidencja przychodów (ryczałt) firmy za rok.
 *
 * Zapisy powstają z dokumentów, które już są w aplikacji:
 * - faktury sprzedaży wystawione w aplikacji i pobrane z KSeF (przychód, kol. 7),
 * - faktury zakupu z KSeF zaksięgowane jako koszt, wg kategorii KPiR (kol. 10, 11, 12, 13, 16),
 * - dokumenty spoza KSeF z odczytanymi kwotami (paragony, faktury papierowe),
 * - listy płac (wynagrodzenia brutto i składki pracodawcy, kol. 12),
 * - zapisy ręczne księgowej (tabela kpir_entries).
 * Księgowa może wyłączyć zapis z księgi albo zmienić stawkę ryczałtu (tabela kpir_overrides).
 * Numer Lp nadajemy po dacie zdarzenia, w kolejności dokumentów.
 */

export { purchaseCost }

export type KpirSource =
  'sprzedaz' | 'kasa' | 'ksef_sprzedaz' | 'ksef_zakup' | 'dokument' | 'place' | 'amortyzacja' | 'reczny'

export const KPIR_SOURCE_LABELS: Record<KpirSource, string> = {
  sprzedaz: 'Faktura sprzedaży',
  kasa: 'Sprzedaż z kasy',
  ksef_sprzedaz: 'Sprzedaż z KSeF',
  ksef_zakup: 'Zakup z KSeF',
  dokument: 'Dokument',
  place: 'Lista płac',
  amortyzacja: 'Amortyzacja',
  reczny: 'Zapis ręczny',
}

export interface KpirRow {
  key: string
  lp: number
  date: string
  doc: string
  ksef: string | null
  nip: string | null
  country: string | null
  name: string
  address: string
  description: string
  k7: number
  k8: number
  k10: number
  k11: number
  k12: number
  k13: number
  k15: number
  k16: number
  k16desc: string | null
  notes: string | null
  source: KpirSource
  /** ryczałt: stawka w % (ewidencja przychodów); przy podziale na stawki – stawka pierwszej części */
  rate: number | null
  /** ryczałt od 2027 r.: rodzaj przychodu (ustalony: z zapisu albo domyślny) */
  ryczaltKind?: RyczaltRevenueKind | null
  /** rodzaj przychodu wybrany w zapisie (null – domyślny z ustawień) */
  ryczaltKindOverride?: RyczaltRevenueKind | null
  /** kontrahent był podmiotem powiązanym w dniu przychodu */
  related?: boolean | null
  /** ręczne oznaczenie powiązania w zapisie (null – wg NIP i listy podmiotów powiązanych) */
  relatedOverride?: boolean | null
  relatedBasis?: string | null
  /** ryczałt od 2027 r.: kwota zapisu podzielona na stawki (próg 100 000 zł, 15% / 17% od podmiotu powiązanego) */
  rateParts?: RyczaltPart[] | null
  /** ryczałt od 2027 r.: przedmiot umowy (ustalony) i wybrany w zapisie */
  ryczaltSubject?: RyczaltSubject | null
  ryczaltSubjectOverride?: RyczaltSubject | null
  /** data dokumentu (data wpisu), gdy data przychodu podatkowego jest inna */
  entryDate?: string | null
  /** skąd data przychodu (zapłata, korekta, metoda kasowa, ręcznie) */
  revenueDateNote?: string | null
  /** data przychodu ustawiona ręcznie w zapisie */
  revenueDateOverride?: string | null
  /** korekta przychodu: księgowa może ustawić datę także w księdze i w innym roku */
  correction?: boolean
  /** stawkę wybrano ręcznie w zapisie (nie domyślna) */
  rateExplicit?: boolean
  /** podział zapisu czeka na decyzję księgowej (klucz propozycji) */
  proposalKey?: string | null
  /** stawki nie da się ustalić – powód */
  ryczaltBlocked?: string | null
  excluded: boolean
  warnings: string[]
}

export interface KpirMonthSum {
  month: number
  k7: number
  k8: number
  k9: number
  k10: number
  k11: number
  k12: number
  k13: number
  k14: number
  k15: number
  k16: number
  revenue: number
  costs: number
  byRate: Record<string, number>
}

export interface PitSettingsRow {
  company_id: string
  year: number
  zus_variant: string
  zus_sickness: boolean
  zus_base_override: number | null
  zus_accident_rate: number | null
  zus_deduct: boolean
  settlement_period: 'monthly' | 'quarterly'
  income_share: number
  loss_deduction: number
  ryczalt_default_rate: number | null
  /** ryczałt od 2027 r.: rodzaj przychodu domyślnie (null – każdy zapis wg własnej stawki, bez progu) */
  ryczalt_default_kind?: RyczaltRevenueKind | null
  /** ryczałt od 2027 r.: przedmiot umowy domyślnie (null – zapis bez klasyfikacji = inny przychód) */
  ryczalt_default_subject?: RyczaltSubject | null
  kasowy_pit: boolean
  inventory_start: number | null
  inventory_end: number | null
  owner_first_name: string | null
  owner_last_name: string | null
  owner_birth_date: string | null
  tax_office_code: string | null
}

export const DEFAULT_PIT_SETTINGS = (companyId: string, year: number): PitSettingsRow => ({
  company_id: companyId,
  year,
  zus_variant: 'duzy',
  zus_sickness: false,
  zus_base_override: null,
  zus_accident_rate: null,
  zus_deduct: true,
  settlement_period: 'monthly',
  income_share: 100,
  loss_deduction: 0,
  ryczalt_default_rate: null,
  kasowy_pit: false,
  inventory_start: null,
  inventory_end: null,
  owner_first_name: null,
  owner_last_name: null,
  owner_birth_date: null,
  tax_office_code: null,
})

export interface KpirBook {
  year: number
  company: {
    id: string
    name: string
    nip: string
    address: string
    tax_form: string | null
    vat_payer: boolean | null
    ryczalt_rate: number | null
    legal_form: string | null
    accounting_records: string | null
    /** Rok wpisu w historii formy, z którego wzięto formę (null = bieżąca forma z danych firmy) */
    form_from_year: number | null
  }
  settings: PitSettingsRow
  /** początek działalności właściciela (ustawienia ZUS klienta, RRRR-MM-DD) – od kiedy należą się składki */
  businessStart?: string | null
  rows: KpirRow[]
  months: KpirMonthSum[]
  inventories: { id: string; inventory_date: string; amount: number; note: string | null }[]
  warnings: string[]
  /** false, gdy w bazie nie ma jeszcze tabel ksiąg (skrypt SQL nie został uruchomiony) */
  ready: boolean
  /** ryczałt od 2027 r.: podział przychodów na stawki, reguły i podmioty powiązane (null – rok sprzed 2027 albo nie ryczałt) */
  ryczalt?: {
    pkt4: RyczaltSplitResult['pkt4']
    ip17: RyczaltSplitResult['ip17']
    rulesUsed: string[]
    notes: string[]
    /** braki blokujące zamknięcie miesiąca i JPK_EWP (z datą przychodu) */
    blockers: RyczaltSplitResult['blockers']
    proposals: RyczaltProposal[]
    parties: RelatedPartyRow[]
  } | null
}

const num = (v: unknown) => {
  const n = Number(v)
  return Number.isFinite(n) ? n : 0
}

export { isMissingTable }

/** Adres podmiotu z XML faktury FA (Podmiot1 = sprzedawca, Podmiot2 = nabywca). */
export function addressFromFa(xml: string | null | undefined, who: 'Podmiot1' | 'Podmiot2'): string | null {
  if (!xml) return null
  const block = new RegExp(`<(?:\\w+:)?${who}>([\\s\\S]*?)</(?:\\w+:)?${who}>`).exec(xml)?.[1]
  if (!block) return null
  const l1 = /<(?:\w+:)?AdresL1>([^<]*)</.exec(block)?.[1]?.trim()
  const l2 = /<(?:\w+:)?AdresL2>([^<]*)</.exec(block)?.[1]?.trim()
  return [l1, l2].filter(Boolean).join(', ') || null
}

const COST_COLUMN: Record<string, 'k10' | 'k11' | 'k12' | 'k13' | null> = {
  goods: 'k10',
  purchase_side_costs: 'k11',
  salaries: 'k12',
  other_expenses: 'k13',
  car_mixed: 'k13',
  car_business: 'k13',
  rnd: 'k13',
  no_vat_deduction: 'k13',
  fixed_asset: null,
  not_tax_cost: null,
}

function emptyRow(
  partial: Partial<KpirRow> & Pick<KpirRow, 'key' | 'date' | 'doc' | 'name' | 'description' | 'source'>,
): KpirRow {
  return {
    lp: 0,
    ksef: null,
    nip: null,
    country: null,
    address: '',
    k7: 0,
    k8: 0,
    k10: 0,
    k11: 0,
    k12: 0,
    k13: 0,
    k15: 0,
    k16: 0,
    k16desc: null,
    notes: null,
    rate: null,
    excluded: false,
    warnings: [],
    ...partial,
  }
}

/**
 * Ostatnie decyzje księgowej dla propozycji ryczałtu w roku (tabela accounting_decisions, tylko dopisywanie –
 * historia zostaje). Brak tabeli = brak decyzji.
 */
export async function loadRyczaltDecisions(
  supabase: ReturnType<typeof createServiceRoleClient>,
  companyId: string,
  year: number,
): Promise<Record<string, StoredDecision>> {
  const { data, error } = await supabase
    .from('accounting_decisions')
    .select('proposal_key, fingerprint, decision, correction, decided_at')
    .eq('company_id', companyId)
    .eq('area', 'ryczalt')
    .eq('year', year)
    .order('decided_at', { ascending: true })
  if (error) {
    if (isMissingTable(error)) return {}
    throw new Error(error.message)
  }
  const out: Record<string, StoredDecision> = {}
  for (const d of (data ?? []) as {
    proposal_key: string
    fingerprint: string
    decision: StoredDecision['decision']
    correction: { order?: StoredDecision['order'] } | null
  }[]) {
    out[d.proposal_key] = { decision: d.decision, fingerprint: d.fingerprint, order: d.correction?.order ?? null }
  }
  return out
}

function shiftDays(iso: string, days: number) {
  const d = new Date(iso + 'T12:00:00Z')
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}

interface BuyerColumns {
  buyer_id_type: string | null
  buyer_nip: string | null
  buyer_tax_id: string | null
  buyer_eu_code: string | null
  buyer_country: string | null
  buyer_name: string | null
  buyer_address: string | null
  buyer_postal_code: string | null
  buyer_city: string | null
}

/** Dane nabywcy z faktury z aplikacji w kolumnach księgi. */
function buyerColumns(s: BuyerColumns) {
  return {
    nip: s.buyer_id_type === 'NIP' ? cleanNip(s.buyer_nip) || null : s.buyer_tax_id || null,
    country:
      s.buyer_id_type === 'UE'
        ? (s.buyer_eu_code || '').toUpperCase() || null
        : s.buyer_id_type === 'OTHER'
          ? s.buyer_country || null
          : 'UA',
    name: s.buyer_name || 'Klient detaliczny',
    address: [s.buyer_address, [s.buyer_postal_code, s.buyer_city].filter(Boolean).join(' ')]
      .filter(Boolean)
      .join(', '),
  }
}

export async function buildKpirBook(companyId: string, year: number): Promise<KpirBook> {
  await ensureKsefExchangeRatesQuietly(companyId)
  const supabase = createServiceRoleClient()
  const from = `${year}-01-01`
  const to = `${year}-12-31`
  const inYear = (d: string | null | undefined) => !!d && d >= from && d <= to
  const warnings: string[] = []

  const { data: c, error: companyErr } = await supabase
    .from('companies')
    .select(
      'id, name, nip, address, street, postal_code, city, tax_form, vat_payer, ryczalt_rate, legal_form, accounting_records',
    )
    .eq('id', companyId)
    .maybeSingle()
  if (companyErr) throw new Error(companyErr.message)
  if (!c) throw new Error('Nie znaleziono firmy')
  // Forma opodatkowania obowiązująca w roku księgi (historia „od roku”), a gdy jej nie ma – bieżąca z danych firmy
  const { rows: formYears } = await loadTaxFormYears(companyId).catch(() => ({ rows: [] as TaxFormYear[] }))
  const yearForm = formForYear(formYears, year)
  if (yearForm) {
    c.tax_form = yearForm.tax_form
    c.accounting_records = yearForm.accounting_records
    c.ryczalt_rate = yearForm.ryczalt_rate
  }
  const vatPayer = c.vat_payer !== false
  const company = {
    id: c.id,
    name: c.name,
    nip: c.nip,
    address: [c.street || c.address, [c.postal_code, c.city].filter(Boolean).join(' ')].filter(Boolean).join(', '),
    tax_form: c.tax_form,
    vat_payer: c.vat_payer,
    ryczalt_rate: c.ryczalt_rate != null ? num(c.ryczalt_rate) : null,
    legal_form: c.legal_form,
    accounting_records: c.accounting_records,
    form_from_year: yearForm?.year ?? null,
  }

  // ustawienia, zapisy ręczne, korekty (nowe tabele; mogą jeszcze nie istnieć)
  let ready = true
  const [settingsRes, manualRes, overridesRes, invRes, zusRes] = await Promise.all([
    supabase.from('pit_settings').select('*').eq('company_id', companyId).eq('year', year).maybeSingle(),
    // Wszystkie strony: PostgREST oddaje najwyżej 1000 wierszy, a korekty są ze wszystkich lat (audyt 29.12.2026, PERF-01)
    allRows(
      supabase
        .from('kpir_entries')
        .select('*')
        .eq('company_id', companyId)
        .gte('entry_date', from)
        .lte('entry_date', to)
        .order('entry_date'),
    ),
    allRows(supabase.from('kpir_overrides').select('*').eq('company_id', companyId), { key: 'source_key' }),
    allRows(
      supabase
        .from('kpir_inventories')
        .select('id, inventory_date, amount, note')
        .eq('company_id', companyId)
        .gte('inventory_date', from)
        .lte('inventory_date', to)
        .order('inventory_date'),
    ),
    supabase.from('zus_client_settings').select('business_start').eq('company_id', companyId).maybeSingle(),
  ])
  // Błąd odczytu to nie „brak zapisów”: księga bez korekt miałaby złe stawki i wyłączone koszty
  for (const r of [settingsRes, manualRes, overridesRes, invRes, zusRes])
    if (r.error && !isMissingTable(r.error)) throw new Error(r.error.message)
  if ([settingsRes, manualRes, overridesRes, invRes].some(r => isMissingTable(r.error))) {
    ready = false
    warnings.push(
      'Baza nie ma jeszcze tabel ksiąg. Uruchom skrypt SQL 041-ksiegi-pit.sql, żeby zapisywać ustawienia i zapisy ręczne.',
    )
  }
  const settings: PitSettingsRow = {
    ...DEFAULT_PIT_SETTINGS(companyId, year),
    ...((settingsRes.data as Partial<PitSettingsRow> | null) ?? {}),
  }
  for (const k of [
    'zus_base_override',
    'zus_accident_rate',
    'income_share',
    'loss_deduction',
    'ryczalt_default_rate',
    'inventory_start',
    'inventory_end',
  ] as const) {
    const v = settings[k]
    if (v != null) (settings as unknown as Record<string, number>)[k] = num(v)
  }
  const overrides = new Map<
    string,
    {
      excluded: boolean
      ryczalt_rate: number | null
      ryczalt_kind: RyczaltRevenueKind | null
      ryczalt_related: boolean | null
      ryczalt_subject: RyczaltSubject | null
      ryczalt_revenue_date: string | null
    }
  >(
    ((overridesRes.data ?? []) as Record<string, unknown>[]).map(o => [
      String(o.source_key),
      {
        excluded: !!o.excluded,
        ryczalt_rate: o.ryczalt_rate != null ? num(o.ryczalt_rate) : null,
        ryczalt_kind: isRyczaltKind(o.ryczalt_kind) ? o.ryczalt_kind : null,
        ryczalt_related: typeof o.ryczalt_related === 'boolean' ? o.ryczalt_related : null,
        ryczalt_subject: isRyczaltSubject(o.ryczalt_subject) ? o.ryczalt_subject : null,
        ryczalt_revenue_date:
          typeof o.ryczalt_revenue_date === 'string' && /^\d{4}-\d{2}-\d{2}/.test(o.ryczalt_revenue_date)
            ? o.ryczalt_revenue_date.slice(0, 10)
            : null,
      },
    ]),
  )
  const defaultRate = settings.ryczalt_default_rate ?? company.ryczalt_rate ?? 8.5
  // ryczałt od 2027 r.: data przychodu podatkowego decyduje o stawce nadwyżki (chronologia – stanowisko MF)
  const ryczalt2027 = company.tax_form === 'ryczalt' && year >= RYCZALT_RELATED_FROM_YEAR
  const cashWindow = ryczalt2027 && !!settings.kasowy_pit
  const unpaidCash: string[] = []

  const rows: KpirRow[] = []
  const manualDates = [...overrides].flatMap(([key, o]) =>
    o.ryczalt_revenue_date ? [{ key, date: o.ryczalt_revenue_date }] : [],
  )

  // Sprzedaż z aplikacji
  const sales = await fetchAll((a, b) =>
    supabase
      .from('sales_invoices')
      .select(
        'id, kind, number, issue_date, sale_date, paid_at, payment_status, currency, exchange_rate, net_total, gross_total, buyer_nip, buyer_tax_id, buyer_eu_code, buyer_id_type, buyer_country, buyer_name, buyer_address, buyer_postal_code, buyer_city, ksef_number, ksef_status, order_total, advance_invoices, corrected_issue_date, correction_reason',
      )
      .eq('company_id', companyId)
      .eq('status', 'issued')
      // metoda kasowa (ryczałt od 2027 r.): przychód w dniu zapłaty – faktura może być z poprzedniego roku
      .or(
        revenueWindow('sale', manualDates, {
          from,
          to,
          issueFrom: cashWindow ? `${year - 1}-01-01` : shiftDays(from, -62),
          issueTo: shiftDays(to, 62),
        }),
      )
      .order('issue_date')
      .order('id')
      .range(a, b),
  )
  const ownKsef = new Set<string>()
  // Zaliczki na całe zamówienie bez faktury końcowej: przychód w dniu wydania towaru, który wpisała firma
  const orders = await paidOrders(companyId, vatPayer)
  const noDate = orders.filter(x => !x.date && inYear(String(x.buyer.issue_date)))
  if (noDate.length) warnings.push(missingDeliveryText(noDate))
  const noRate = orders.filter(x => x.date && inYear(x.date) && x.revenuePln == null)
  if (noRate.length) warnings.push(missingDeliveryRateText(noRate))
  for (const x of orders) {
    if (!x.date || !inYear(x.date) || x.revenuePln == null) continue
    const z = x.buyer as unknown as BuyerColumns & { ksef_status: string | null; ksef_number: string | null }
    rows.push(
      emptyRow({
        key: `sale:${x.id}`,
        date: x.date,
        doc: x.numbers,
        ksef: z.ksef_status === 'accepted' ? z.ksef_number : null,
        ...buyerColumns(z),
        description: 'Sprzedaż towarów i usług (zamówienie opłacone zaliczkami)',
        k7: x.revenuePln,
        source: 'sprzedaz',
        notes: 'Przychód w dniu wydania towaru wpisanym na fakturze zaliczkowej',
      }),
    )
  }
  for (const s of sales ?? []) {
    if (s.ksef_number) ownKsef.add(s.ksef_number)
    if (s.kind === 'PRO' || s.kind === 'ZAL' || s.kind === 'KOR_ZAL') continue
    // Przychód powstaje w dniu wydania towaru / wykonania usługi, nie później niż w dniu wystawienia faktury
    const correction = isCorrectionKind(s.kind)
    const manual = correction ? (overrides.get(`sale:${s.id}`)?.ryczalt_revenue_date ?? null) : null
    let date = revenueDay(s, manual)
    let revenueDateNote = correction ? correctionDateNote(date, s.issue_date, !!manual) : null
    if (ryczalt2027 && !correction) {
      // 2026 r. liczony po staremu (data sprzedaży) – faktura z 2026 r. była już przychodem 2026 r.
      if (year === RYCZALT_RELATED_FROM_YEAR && date < `${year}-01-01`) continue
      const rd = saleRevenueDate(s, { cashMethod: !!settings.kasowy_pit })
      if (rd.unpaidCash) {
        // metoda kasowa: bez zapłaty nie ma przychodu – nie liczymy go do progu (ostrzeżenie, bez blokady)
        if (inYear(date)) unpaidCash.push(s.number || 'bez numeru')
        continue
      }
      revenueDateNote = rd.date !== date ? rd.note : null
      date = rd.date
    }
    if (!inYear(date)) continue
    const rate = !isHomeCurrency(s.currency) ? num(s.exchange_rate) : 1
    // Faktura końcowa: przychodem jest całe zamówienie (reszta + rozliczone zaliczki), po kursie z tej faktury
    const advances = s.kind === 'ROZ' ? advancesValue(s.advance_invoices, vatPayer) : 0
    const amount = round2(((vatPayer ? num(s.net_total) : num(s.gross_total)) + advances) * rate)
    const row = emptyRow({
      key: `sale:${s.id}`,
      date,
      doc: s.number || 'bez numeru',
      ksef: s.ksef_status === 'accepted' ? s.ksef_number : null,
      ...buyerColumns(s),
      description: correction ? 'Korekta sprzedaży' : 'Sprzedaż towarów i usług',
      k7: amount,
      source: 'sprzedaz',
      revenueDateNote,
      ...(correction && {
        correction,
        revenueDateOverride: manual,
        entryDate: date === s.issue_date ? null : s.issue_date,
      }),
      notes: advances ? `W tym rozliczone zaliczki ${round2(advances * rate).toFixed(2)} грн` : null,
    })
    if (!isHomeCurrency(s.currency) && !rate) row.warnings.push('Немає курсу валюти')
    rows.push(row)
  }

  // Sprzedaż z kasy fiskalnej (raporty miesięczne / dobowe)
  const { reports: cash } = await loadCashReports(companyId, { fromMonth: `${year}-01`, toMonth: `${year}-12` }).catch(
    () => ({ reports: [] }),
  )
  for (const c of cash) {
    if (!inYear(c.date_to)) continue
    const row = emptyRow({
      key: `kasa:${c.id}`,
      date: c.date_to,
      doc: c.report_number || (c.date_from === c.date_to ? `RD ${c.date_to}` : `RM ${c.period_month}`),
      name: 'Sprzedaż z kasy rejestrującej',
      address: company.address,
      description: `Sprzedaż z kasy fiskalnej${c.receipts_count ? ` (${c.receipts_count} parag.)` : ''}`,
      k7: round2(vatPayer ? c.net_total : c.gross_total),
      source: 'kasa',
    })
    if (c.status === 'to_verify') row.warnings.push('Raport z kasy do sprawdzenia: porównaj kwoty z wydrukiem')
    rows.push(row)
  }

  // Sprzedaż z KSeF (wystawiona poza aplikacją)
  const ksefSales = await fetchAll(
    (a, b) =>
      supabase
        .from('ksef_imported_invoices')
        .select(
          'id, ksef_number, invoice_number, issue_date, sale_date, buyer_nip, buyer_identifier_value, buyer_name, net_amount, vat_amount, gross_amount, net_pln, vat_pln, gross_pln, exchange_rate, currency, review_status, booking_type, invoice_type, xml_content',
        )
        .eq('company_id', companyId)
        .eq('subject_type', 'Subject1')
        .or(
          revenueWindow('ksefs', manualDates, {
            from,
            to,
            issueFrom: shiftDays(from, -62),
            issueTo: shiftDays(to, 62),
          }),
        )
        .order('issue_date')
        .order('id')
        .range(a, b),
    { pageSize: 500 },
  )
  for (const s of ksefSales ?? []) {
    if (s.review_status === 'hidden' || s.review_status === 'rejected') continue
    if (s.ksef_number && ownKsef.has(s.ksef_number)) continue
    const correction = isCorrectionKind(s.invoice_type)
    const manual = correction ? (overrides.get(`ksefs:${s.id}`)?.ryczalt_revenue_date ?? null) : null
    const date = revenueDay({ ...s, kind: s.invoice_type }, manual)
    if (!inYear(date)) continue
    const row = emptyRow({
      key: `ksefs:${s.id}`,
      date,
      ...(correction && {
        correction,
        revenueDateOverride: manual,
        revenueDateNote: correctionDateNote(date, s.issue_date, !!manual),
        entryDate: date === s.issue_date ? null : s.issue_date,
      }),
      doc: s.invoice_number || s.ksef_number || 'bez numeru',
      ksef: s.ksef_number,
      nip: cleanNip(s.buyer_nip) || s.buyer_identifier_value || null,
      country: cleanNip(s.buyer_nip) ? 'UA' : null,
      name: s.buyer_name || 'Klient',
      address: addressFromFa(s.xml_content, 'Podmiot2') ?? '',
      description: 'Sprzedaż towarów i usług',
      // Kwoty w UAH: faktury walutowe po kursie НБУ
      k7: round2(vatPayer ? num(s.net_pln) : num(s.gross_pln) || num(s.net_pln) + num(s.vat_pln)),
      source: 'ksef_sprzedaz',
    })
    if (/^(kor_?)?zal/i.test(s.invoice_type ?? ''))
      row.warnings.push(
        'Faktura zaliczkowa z innego programu: zaliczka nie jest przychodem przed dostawą. Gdy dostawa jest w innym miesiącu, wyłącz ten zapis i dodaj przychód ręcznie w dniu dostawy',
      )
    if (!isHomeCurrency(s.currency)) {
      if (num(s.exchange_rate)) row.notes = `${s.currency}, kurs ${num(s.exchange_rate)}`
      else row.warnings.push('Рахунок у валюті без курсу НБУ: суму не перераховано в гривні')
    }
    rows.push(row)
  }

  // Zakupy z KSeF zaksięgowane jako koszt (albo przychód)
  const purchases = await fetchAll(
    (a, b) =>
      supabase
        .from('ksef_imported_invoices')
        .select(
          'id, ksef_number, invoice_number, issue_date, booking_date, booking_type, seller_nip, seller_name, net_amount, vat_amount, net_pln, vat_pln, exchange_rate, currency, kpir_category, car_split, xml_content, cost_spread, origin',
        )
        .eq('company_id', companyId)
        .eq('subject_type', 'Subject2')
        .in('booking_type', ['cost', 'revenue'])
        .gte('booking_date', from)
        .lte('booking_date', to)
        .order('booking_date')
        .order('id')
        .range(a, b),
    { pageSize: 500 },
  )
  for (const p of purchases ?? []) {
    const base = {
      key: `ksefz:${p.id}`,
      date: p.booking_date as string,
      doc: p.invoice_number || p.ksef_number || 'bez numeru',
      // Faktura / paragon ze zdjęcia nie ma numeru KSeF
      ksef: outsideKsef(p.origin) ? null : p.ksef_number,
      nip: cleanNip(p.seller_nip) || null,
      country: cleanNip(p.seller_nip) ? 'UA' : null,
      name: p.seller_name || 'Dostawca',
      address: addressFromFa(p.xml_content, 'Podmiot1') ?? '',
      source: 'ksef_zakup' as const,
    }
    if (p.booking_type === 'revenue') {
      rows.push(emptyRow({ ...base, description: 'Pozostałe przychody', k8: round2(num(p.net_pln)) }))
      continue
    }
    const split = readCarSplit(p.car_split)
    if (split) {
      // Faktura podzielona na auta: jeden wpis, a koszt każdej części w swojej kolumnie
      const cols: Partial<Record<'k10' | 'k11' | 'k12' | 'k13', number>> = {}
      const notes: string[] = []
      for (const x of scaleParts(split, num(p.net_pln), num(p.vat_pln), vatPayer)) {
        const c = COST_COLUMN[x.part.category]
        if (!c || !x.cost) continue
        cols[c] = round2((cols[c] ?? 0) + x.cost)
        notes.push(`${x.part.label || 'Reszta'}: ${Math.round(partCostShare(x.part) * 1000) / 10}%`)
      }
      if (!Object.keys(cols).length) continue
      const row = emptyRow({
        ...base,
        description: 'Pozostałe wydatki',
        ...cols,
        notes: `Podział na auta (część w kosztach): ${notes.join('; ')}`,
      })
      if (!isHomeCurrency(p.currency) && !num(p.exchange_rate))
        row.warnings.push('Рахунок у валюті без курсу НБУ: суму не перераховано в гривні')
      if (p.cost_spread && p.cost_spread !== 'none')
        row.warnings.push('Koszt rozliczany w czasie: w KPiR ujęto całość w dacie księgowania')
      rows.push(row)
      continue
    }
    const col = COST_COLUMN[p.kpir_category ?? 'other_expenses'] ?? (p.kpir_category ? null : 'k13')
    if (!col) continue // środek trwały (ewidencja ŚT) albo wydatek niebędący kosztem
    const cost = purchaseCost(num(p.net_pln), num(p.vat_pln), p.kpir_category, vatPayer)
    const row = emptyRow({
      ...base,
      description:
        p.kpir_category === 'goods'
          ? 'Zakup towarów i materiałów'
          : p.kpir_category === 'salaries'
            ? 'Wynagrodzenia'
            : p.kpir_category === 'purchase_side_costs'
              ? 'Koszty uboczne zakupu'
              : 'Pozostałe wydatki',
      [col]: cost.amount,
      notes: cost.note,
    })
    if (p.kpir_category === 'rnd') {
      row.k16 = cost.amount
      row.k16desc = 'Koszty działalności badawczo-rozwojowej'
    }
    if (!isHomeCurrency(p.currency) && !num(p.exchange_rate))
      row.warnings.push('Рахунок у валюті без курсу НБУ: суму не перераховано в гривні')
    if (p.cost_spread && p.cost_spread !== 'none')
      row.warnings.push('Koszt rozliczany w czasie: w KPiR ujęto całość w dacie księgowania')
    rows.push(row)
  }

  // Dokumenty spoza KSeF (paragony, faktury papierowe)
  const { data: docs, error: docsErr } = await allRows(
    supabase
      .from('documents')
      .select(
        'id, document_type, file_name, original_file_name, month, doc_date, ai_issue_date, related_invoice_id, ai_net_amount, ai_vat_amount, ai_gross_amount, ai_invoice_number, ai_contractor_name, ai_contractor_nip, amount',
      )
      .eq('company_id', companyId)
      .in('document_type', ['invoice', 'cost_invoice', 'receipt', 'sales_invoice'])
      .is('related_invoice_id', null)
      // Zdjęcie faktury, która jest już w KSeF / w Fakturach sprzedaży, albo dubel – liczy się tylko raz
      .is('duplicate_of', null)
      .is('ksef_invoice_id', null)
      .is('sales_invoice_id', null)
      .or(
        `and(doc_date.gte.${from},doc_date.lte.${to}),and(doc_date.is.null,month.gte.${year}-01,month.lte.${year}-12)`,
      ),
  )
  if (docsErr) throw new Error(docsErr.message)
  let waitingReceipts = 0
  for (const d of docs ?? []) {
    const date = d.doc_date || d.ai_issue_date || (d.month ? `${d.month}-01` : null)
    if (!inYear(date)) continue
    const sale = d.document_type === 'sales_invoice'
    const net = d.ai_net_amount != null ? num(d.ai_net_amount) : null
    const gross = d.ai_gross_amount != null ? num(d.ai_gross_amount) : d.amount != null ? num(d.amount) : null
    // VAT z paragonu nie jest odliczany, więc kosztem jest kwota brutto
    const value = vatPayer && d.document_type !== 'receipt' ? net : (gross ?? net)
    const row = emptyRow({
      key: `doc:${d.id}`,
      date: date as string,
      doc: d.ai_invoice_number || d.original_file_name || d.file_name || 'dokument',
      nip: cleanNip(d.ai_contractor_nip) || null,
      country: cleanNip(d.ai_contractor_nip) ? 'UA' : null,
      name: d.ai_contractor_name || 'Kontrahent',
      description: sale ? 'Sprzedaż towarów i usług' : 'Pozostałe wydatki',
      source: 'dokument',
      ...(sale ? { k7: round2(value ?? 0) } : { k13: round2(value ?? 0) }),
    })
    if (value == null) row.warnings.push('Dokument bez odczytanych kwot: uzupełnij kwotę albo dodaj zapis ręczny')
    // Czeka na decyzję: „Przywróć do księgi” zapisuje korektę bez wyłączenia
    if (receiptWaits(d.document_type, date) && !overrides.has(row.key)) {
      row.excluded = true
      row.warnings.push(RECEIPT_ROW_NOTE)
      waitingReceipts++
    }
    rows.push(row)
  }

  if (waitingReceipts && company.tax_form !== 'ryczalt')
    warnings.push(`${receiptsWaitingText(waitingReceipts)} Listę pokazuje przełącznik „Pokaż wyłączone”.`)

  // Listy płac
  for (const p of await loadPayrollCosts(companyId, from, to)) {
    if (!p.amount) continue
    rows.push(
      emptyRow({
        key: `pay:${p.id}`,
        date: p.date,
        doc: p.name || `Lista płac ${p.date}`,
        name: 'Pracownicy wg listy płac',
        description: 'Wynagrodzenia brutto i składki pracodawcy',
        k12: p.amount,
        source: 'place',
        notes: `Wynagrodzenie jest kosztem w miesiącu wypłaty (albo za który należne, jeśli wypłacone w terminie)${p.zusBenefits ? `. Bez zasiłków z ZUS ${p.zusBenefits.toFixed(2)} грн` : ''}`,
      }),
    )
  }

  // Zapisy ręczne
  for (const e of (manualRes.data ?? []) as Record<string, unknown>[]) {
    rows.push(
      emptyRow({
        key: `man:${e.id}`,
        date: String(e.entry_date),
        doc: String(e.doc_number ?? ''),
        ksef: (e.ksef_number as string) || null,
        nip: (e.counterparty_nip as string) || null,
        country: (e.counterparty_country as string) || null,
        name: String(e.counterparty_name ?? '') || '—',
        address: String(e.counterparty_address ?? ''),
        description: String(e.description ?? ''),
        k7: num(e.k7),
        k8: num(e.k8),
        k10: num(e.k10),
        k11: num(e.k11),
        k12: num(e.k12),
        k13: num(e.k13),
        k15: num(e.k15),
        k16: num(e.k16),
        k16desc: (e.k16_desc as string) || null,
        notes: (e.notes as string) || null,
        rate: e.ryczalt_rate != null ? num(e.ryczalt_rate) : null,
        source: 'reczny',
      }),
    )
  }

  // Amortyzacja środków trwałych i WNiP (ewidencja ŚT)
  const { assets } = await loadAssets(companyId)
  const dep = monthlyDepreciation(assets, year)
  for (const [m, d] of Object.entries(dep)) {
    if (!d.taxCost) continue
    const last = new Date(Date.UTC(year, Number(m), 0)).getUTCDate()
    const mm = String(m).padStart(2, '0')
    rows.push(
      emptyRow({
        key: `dep:${year}-${mm}`,
        date: `${year}-${mm}-${String(last).padStart(2, '0')}`,
        doc: `AM/${mm}/${year}`,
        name: company.name,
        address: company.address,
        description: 'Amortyzacja środków trwałych i WNiP',
        k13: d.taxCost,
        source: 'amortyzacja',
        notes:
          d.amount !== d.taxCost
            ? `Odpis ${d.amount.toFixed(2)} грн, kosztem ${d.taxCost.toFixed(2)} грн (limit dla samochodu)`
            : `Plan amortyzacji: ${d.items.length} poz.`,
      }),
    )
  }

  // Korekty księgowej, stawki ryczałtu, numeracja
  for (const r of rows) {
    const o = overrides.get(r.key)
    if (o?.excluded) r.excluded = true
    if (r.k7 || r.k8) {
      // stawka ręczna: korekta w ewidencji albo stawka wpisana w zapisie ręcznym (nie domyślna z ustawień)
      r.rateExplicit = o?.ryczalt_rate != null || (r.source === 'reczny' && r.rate != null)
      r.rate = o?.ryczalt_rate ?? r.rate ?? defaultRate
      r.ryczaltKindOverride = o?.ryczalt_kind ?? null
      r.ryczaltSubjectOverride = o?.ryczalt_subject ?? null
      r.relatedOverride = o?.ryczalt_related ?? null
      // data przychodu ustawiona ręcznie (okres rozliczeniowy z umowy, korekta z błędu, zapłata spoza aplikacji)
      const rd = ryczalt2027 && !r.correction ? o?.ryczalt_revenue_date : null
      if (rd && rd.slice(0, 4) === String(year) && rd !== r.date) {
        r.entryDate = r.date
        r.date = rd
        r.revenueDateOverride = rd
        r.revenueDateNote = 'data przychodu ustawiona ręcznie w zapisie'
      } else if (rd) {
        r.revenueDateOverride = rd
        if (rd.slice(0, 4) !== String(year))
          r.warnings.push(
            `Data przychodu ${rd} jest w innym roku niż księga – zapis zostaje w dacie dokumentu; przenieś go do właściwego roku (np. zapis ręczny) albo popraw datę.`,
          )
      }
    }
  }

  // Ryczałt od 2027 r.: rodzaj przychodu, podmiot powiązany i podział na stawki (Dz.U. 2026 poz. 1585)
  let ryczalt: KpirBook['ryczalt'] = null
  if (company.tax_form === 'ryczalt' && year >= 2027) {
    const partiesRes = await supabase
      .from('ryczalt_related_parties')
      .select('id, counterparty_nip, counterparty_name, related, basis_code, basis_note, valid_from, valid_to')
      .eq('company_id', companyId)
      .is('removed_at', null)
      .order('valid_from')
    if (partiesRes.error && !isMissingTable(partiesRes.error)) throw new Error(partiesRes.error.message)
    const parties = (partiesRes.data ?? []) as RelatedPartyRow[]
    const defaultKind = isRyczaltKind(settings.ryczalt_default_kind) ? settings.ryczalt_default_kind : null
    const defaultSubject = isRyczaltSubject(settings.ryczalt_default_subject) ? settings.ryczalt_default_subject : null
    const decisions = await loadRyczaltDecisions(supabase, companyId, year)
    const revenueRows = rows.filter(r => !r.excluded && (r.k7 || r.k8))
    const split = splitBookRevenue(
      revenueRows.map(r => ({
        key: r.key,
        date: r.date,
        nip: r.nip,
        amount: round2(r.k7 + r.k8),
        rate: r.rate,
        rateExplicit: r.rateExplicit,
        subject: r.ryczaltSubjectOverride ?? null,
        kind: r.ryczaltKindOverride ?? null,
        related: r.relatedOverride ?? null,
      })),
      { year, defaultKind, defaultSubject, parties, decisions },
    )
    if (split) {
      for (const r of revenueRows) {
        const s = split.byKey.get(r.key)
        if (!s) continue
        r.ryczaltKind = s.kind
        r.ryczaltSubject = s.subject
        r.proposalKey = s.proposalKey
        r.ryczaltBlocked = s.blocked
        r.related = s.related
        r.relatedBasis = s.relatedBasis
        r.rateParts = s.parts
        // zapis bez ustalonej stawki nie pokazuje stawki domyślnej (blokada zamiast 8,5%)
        r.rate = s.parts.length ? s.parts[0].rate : null
      }
      const blockers = [...split.result.blockers]
      ryczalt = {
        pkt4: split.result.pkt4,
        ip17: split.result.ip17,
        rulesUsed: split.result.rulesUsed,
        notes: split.result.notes,
        blockers,
        proposals: split.result.proposals,
        parties,
      }
      warnings.push(...split.result.notes)
    }
  }
  if (unpaidCash.length)
    warnings.push(
      `Metoda kasowa: ${unpaidCash.length} ${unpaidCash.length === 1 ? 'faktura nie jest oznaczona' : 'faktur nie jest oznaczonych'} jako zapłacona (${unpaidCash.slice(0, 5).join(', ')}${unpaidCash.length > 5 ? '…' : ''}) – przychód powstanie w dniu zapłaty, więc nie ma ich w ewidencji ani w progu 100 000 грн.`,
    )
  rows.sort(
    (a, b) =>
      a.date.localeCompare(b.date) ||
      a.source.localeCompare(b.source) ||
      a.doc.localeCompare(b.doc, 'pl', { numeric: true }),
  )
  let lp = 0
  for (const r of rows) if (!r.excluded) r.lp = ++lp

  const months: KpirMonthSum[] = Array.from({ length: 12 }, (_, i) => ({
    month: i + 1,
    k7: 0,
    k8: 0,
    k9: 0,
    k10: 0,
    k11: 0,
    k12: 0,
    k13: 0,
    k14: 0,
    k15: 0,
    k16: 0,
    revenue: 0,
    costs: 0,
    byRate: {},
  }))
  for (const r of rows) {
    if (r.excluded) continue
    const m = months[Number(r.date.slice(5, 7)) - 1]
    m.k7 += r.k7
    m.k8 += r.k8
    m.k10 += r.k10
    m.k11 += r.k11
    m.k12 += r.k12
    m.k13 += r.k13
    m.k15 += r.k15
    m.k16 += r.k16
    if (r.rateParts && (r.k7 || r.k8)) {
      for (const p of r.rateParts) m.byRate[String(p.rate)] = round2((m.byRate[String(p.rate)] ?? 0) + p.amount)
    } else if (r.rate != null && (r.k7 || r.k8)) {
      const k = String(r.rate)
      m.byRate[k] = round2((m.byRate[k] ?? 0) + r.k7 + r.k8)
    }
  }
  for (const m of months) {
    for (const k of ['k7', 'k8', 'k10', 'k11', 'k12', 'k13', 'k15', 'k16'] as const) m[k] = round2(m[k])
    m.k9 = round2(m.k7 + m.k8)
    m.k14 = round2(m.k12 + m.k13)
    m.revenue = m.k9
    m.costs = round2(m.k10 + m.k11 + m.k14)
  }

  if (rows.some(r => !r.excluded && !r.address && r.source !== 'place')) {
    warnings.push(
      'Część zapisów nie ma adresu kontrahenta. Księga i JPK_PKPIR wymagają adresu: uzupełnij dane kontrahentów albo pobierz XML faktur z KSeF.',
    )
  }

  return {
    year,
    company,
    settings,
    businessStart: (zusRes.data?.business_start as string | null | undefined) ?? null,
    rows,
    months,
    inventories: (
      (invRes.data ?? []) as { id: string; inventory_date: string; amount: number; note: string | null }[]
    ).map(i => ({ ...i, amount: num(i.amount) })),
    warnings,
    ready,
    ryczalt,
  }
}

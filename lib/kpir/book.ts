import { ensureKsefExchangeRatesQuietly } from '@/lib/ksef/exchange-rates'
import { loadCashReports } from '@/lib/cash-register/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { cleanNip } from '@/lib/invoicing/validators'
import { isMissingTable } from '@/lib/db-missing'
import { loadAssets, monthlyDepreciation } from '@/lib/assets/server'
import { outsideKsef } from '@/lib/invoicing/misk-delivery-core'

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

export type KpirSource = 'sprzedaz' | 'kasa' | 'ksef_sprzedaz' | 'ksef_zakup' | 'dokument' | 'place' | 'amortyzacja' | 'reczny'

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
  /** ryczałt: stawka w % (ewidencja przychodów) */
  rate: number | null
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
  company: { id: string; name: string; nip: string; address: string; tax_form: string | null; vat_payer: boolean | null; ryczalt_rate: number | null; legal_form: string | null; accounting_records: string | null }
  settings: PitSettingsRow
  rows: KpirRow[]
  months: KpirMonthSum[]
  inventories: { id: string; inventory_date: string; amount: number; note: string | null }[]
  warnings: string[]
  /** false, gdy w bazie nie ma jeszcze tabel ksiąg (skrypt SQL nie został uruchomiony) */
  ready: boolean
}

const r2 = (n: number) => Math.round(n * 100) / 100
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

function emptyRow(partial: Partial<KpirRow> & Pick<KpirRow, 'key' | 'date' | 'doc' | 'name' | 'description' | 'source'>): KpirRow {
  return {
    lp: 0,
    ksef: null,
    nip: null,
    country: null,
    address: '',
    k7: 0, k8: 0, k10: 0, k11: 0, k12: 0, k13: 0, k15: 0, k16: 0,
    k16desc: null,
    notes: null,
    rate: null,
    excluded: false,
    warnings: [],
    ...partial,
  }
}

/** Wartość kosztu z faktury zakupu wg kategorii i statusu VAT (netto + nieodliczony VAT, auto mieszane 75%). */
export function purchaseCost(net: number, vat: number, category: string | null, vatPayer: boolean): { amount: number; note: string | null } {
  if (!vatPayer) {
    const gross = net + vat
    return category === 'car_mixed' ? { amount: r2(gross * 0.75), note: 'Pojazd mieszany: 75% wydatku' } : { amount: r2(gross), note: null }
  }
  switch (category) {
    case 'no_vat_deduction':
      return { amount: r2(net + vat), note: 'VAT nieodliczony w koszcie' }
    case 'car_mixed':
      return { amount: r2((net + vat * 0.5) * 0.75), note: 'Pojazd mieszany: 75% z netto i 50% nieodliczonego VAT' }
    default:
      return { amount: r2(net), note: null }
  }
}

function shiftDays(iso: string, days: number) {
  const d = new Date(iso + 'T12:00:00Z')
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}

export async function buildKpirBook(companyId: string, year: number): Promise<KpirBook> {
  await ensureKsefExchangeRatesQuietly(companyId)
  const supabase = createServiceRoleClient()
  const from = `${year}-01-01`
  const to = `${year}-12-31`
  const inYear = (d: string | null | undefined) => !!d && d >= from && d <= to
  const warnings: string[] = []

  const { data: c } = await supabase
    .from('companies')
    .select('id, name, nip, address, street, postal_code, city, tax_form, vat_payer, ryczalt_rate, legal_form, accounting_records')
    .eq('id', companyId)
    .maybeSingle()
  if (!c) throw new Error('Nie znaleziono firmy')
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
  }

  // ---------- ustawienia, zapisy ręczne, korekty (nowe tabele; mogą jeszcze nie istnieć) ----------
  let ready = true
  const [settingsRes, manualRes, overridesRes, invRes] = await Promise.all([
    supabase.from('pit_settings').select('*').eq('company_id', companyId).eq('year', year).maybeSingle(),
    supabase.from('kpir_entries').select('*').eq('company_id', companyId).gte('entry_date', from).lte('entry_date', to).order('entry_date'),
    supabase.from('kpir_overrides').select('source_key, excluded, ryczalt_rate').eq('company_id', companyId),
    supabase.from('kpir_inventories').select('id, inventory_date, amount, note').eq('company_id', companyId).gte('inventory_date', from).lte('inventory_date', to).order('inventory_date'),
  ])
  if ([settingsRes, manualRes, overridesRes, invRes].some(r => isMissingTable(r.error))) {
    ready = false
    warnings.push('Baza nie ma jeszcze tabel ksiąg. Uruchom skrypt SQL 041-ksiegi-pit.sql, żeby zapisywać ustawienia i zapisy ręczne.')
  }
  const settings: PitSettingsRow = { ...DEFAULT_PIT_SETTINGS(companyId, year), ...((settingsRes.data as Partial<PitSettingsRow> | null) ?? {}) }
  for (const k of ['zus_base_override', 'zus_accident_rate', 'income_share', 'loss_deduction', 'ryczalt_default_rate', 'inventory_start', 'inventory_end'] as const) {
    const v = settings[k]
    if (v != null) (settings as unknown as Record<string, number>)[k] = num(v)
  }
  const overrides = new Map<string, { excluded: boolean; ryczalt_rate: number | null }>(
    (overridesRes.data ?? []).map(o => [o.source_key, { excluded: !!o.excluded, ryczalt_rate: o.ryczalt_rate != null ? num(o.ryczalt_rate) : null }]),
  )
  const defaultRate = settings.ryczalt_default_rate ?? company.ryczalt_rate ?? 8.5

  const rows: KpirRow[] = []

  // ---------- Sprzedaż z aplikacji ----------
  const { data: sales } = await supabase
    .from('sales_invoices')
    .select('id, kind, number, issue_date, sale_date, currency, exchange_rate, net_total, gross_total, buyer_nip, buyer_tax_id, buyer_eu_code, buyer_id_type, buyer_country, buyer_name, buyer_address, buyer_postal_code, buyer_city, ksef_number, ksef_status')
    .eq('company_id', companyId)
    .eq('status', 'issued')
    .gte('issue_date', shiftDays(from, -62))
    .lte('issue_date', shiftDays(to, 62))
    .order('issue_date')
  const ownKsef = new Set<string>()
  for (const s of sales ?? []) {
    if (s.ksef_number) ownKsef.add(s.ksef_number)
    if (s.kind === 'PRO' || s.kind === 'ZAL' || s.kind === 'KOR_ZAL') continue
    // Przychód powstaje w dniu wydania towaru / wykonania usługi, nie później niż w dniu wystawienia faktury
    const date = s.sale_date && s.sale_date < s.issue_date ? s.sale_date : s.issue_date
    if (!inYear(date)) continue
    const rate = s.currency && s.currency !== 'PLN' ? num(s.exchange_rate) : 1
    const amount = r2((vatPayer ? num(s.net_total) : num(s.gross_total)) * rate)
    const row = emptyRow({
      key: `sale:${s.id}`,
      date,
      doc: s.number || 'bez numeru',
      ksef: s.ksef_status === 'accepted' ? s.ksef_number : null,
      nip: s.buyer_id_type === 'NIP' ? cleanNip(s.buyer_nip) || null : s.buyer_tax_id || null,
      country: s.buyer_id_type === 'UE' ? (s.buyer_eu_code || '').toUpperCase() || null : s.buyer_id_type === 'OTHER' ? s.buyer_country || null : 'PL',
      name: s.buyer_name || 'Klient detaliczny',
      address: [s.buyer_address, [s.buyer_postal_code, s.buyer_city].filter(Boolean).join(' ')].filter(Boolean).join(', '),
      description: s.kind === 'KOR' || s.kind === 'KOR_ROZ' ? 'Korekta sprzedaży' : 'Sprzedaż towarów i usług',
      k7: amount,
      source: 'sprzedaz',
    })
    if (s.currency && s.currency !== 'PLN' && !rate) row.warnings.push('Brak kursu waluty')
    if (s.kind === 'ROZ') row.warnings.push('Faktura rozliczająca zaliczki: sprawdź, czy przychód obejmuje całą wartość sprzedaży')
    rows.push(row)
  }

  // ---------- Sprzedaż z kasy fiskalnej (raporty miesięczne / dobowe) ----------
  const { reports: cash } = await loadCashReports(companyId, { fromMonth: `${year}-01`, toMonth: `${year}-12` }).catch(() => ({ reports: [] }))
  for (const c of cash) {
    if (!inYear(c.date_to)) continue
    const row = emptyRow({
      key: `kasa:${c.id}`,
      date: c.date_to,
      doc: c.report_number || (c.date_from === c.date_to ? `RD ${c.date_to}` : `RM ${c.period_month}`),
      name: 'Sprzedaż z kasy rejestrującej',
      address: company.address,
      description: `Sprzedaż z kasy fiskalnej${c.receipts_count ? ` (${c.receipts_count} parag.)` : ''}`,
      k7: r2(vatPayer ? c.net_total : c.gross_total),
      source: 'kasa',
    })
    if (c.status === 'to_verify') row.warnings.push('Raport z kasy do sprawdzenia: porównaj kwoty z wydrukiem')
    rows.push(row)
  }

  // ---------- Sprzedaż z KSeF (wystawiona poza aplikacją) ----------
  const { data: ksefSales } = await supabase
    .from('ksef_imported_invoices')
    .select('id, ksef_number, invoice_number, issue_date, buyer_nip, buyer_identifier_value, buyer_name, net_amount, vat_amount, gross_amount, net_pln, vat_pln, gross_pln, exchange_rate, currency, review_status, booking_type, xml_content')
    .eq('company_id', companyId)
    .eq('subject_type', 'Subject1')
    .gte('issue_date', from)
    .lte('issue_date', to)
    .order('issue_date')
  for (const s of ksefSales ?? []) {
    if (s.review_status === 'hidden' || s.review_status === 'rejected') continue
    if (s.ksef_number && ownKsef.has(s.ksef_number)) continue
    const row = emptyRow({
      key: `ksefs:${s.id}`,
      date: s.issue_date,
      doc: s.invoice_number || s.ksef_number || 'bez numeru',
      ksef: s.ksef_number,
      nip: cleanNip(s.buyer_nip) || s.buyer_identifier_value || null,
      country: cleanNip(s.buyer_nip) ? 'PL' : null,
      name: s.buyer_name || 'Klient',
      address: addressFromFa(s.xml_content, 'Podmiot2') ?? '',
      description: 'Sprzedaż towarów i usług',
      // Kwoty w PLN: faktury walutowe po średnim kursie NBP z dnia roboczego przed wystawieniem
      k7: r2(vatPayer ? num(s.net_pln) : num(s.gross_pln) || num(s.net_pln) + num(s.vat_pln)),
      source: 'ksef_sprzedaz',
    })
    if ((s.currency ?? 'PLN') !== 'PLN') {
      if (num(s.exchange_rate)) row.notes = `${s.currency}, kurs ${num(s.exchange_rate)}`
      else row.warnings.push('Faktura walutowa bez kursu NBP: kwota nie jest przeliczona na PLN')
    }
    rows.push(row)
  }

  // ---------- Zakupy z KSeF zaksięgowane jako koszt (albo przychód) ----------
  const { data: purchases } = await supabase
    .from('ksef_imported_invoices')
    .select('id, ksef_number, invoice_number, issue_date, booking_date, booking_type, seller_nip, seller_name, net_amount, vat_amount, net_pln, vat_pln, exchange_rate, currency, kpir_category, xml_content, cost_spread, origin')
    .eq('company_id', companyId)
    .eq('subject_type', 'Subject2')
    .in('booking_type', ['cost', 'revenue'])
    .gte('booking_date', from)
    .lte('booking_date', to)
    .order('booking_date')
  for (const p of purchases ?? []) {
    const base = {
      key: `ksefz:${p.id}`,
      date: p.booking_date as string,
      doc: p.invoice_number || p.ksef_number || 'bez numeru',
      // Faktura / paragon ze zdjęcia nie ma numeru KSeF
      ksef: outsideKsef(p.origin) ? null : p.ksef_number,
      nip: cleanNip(p.seller_nip) || null,
      country: cleanNip(p.seller_nip) ? 'PL' : null,
      name: p.seller_name || 'Dostawca',
      address: addressFromFa(p.xml_content, 'Podmiot1') ?? '',
      source: 'ksef_zakup' as const,
    }
    if (p.booking_type === 'revenue') {
      rows.push(emptyRow({ ...base, description: 'Pozostałe przychody', k8: r2(num(p.net_pln)) }))
      continue
    }
    const col = COST_COLUMN[p.kpir_category ?? 'other_expenses'] ?? (p.kpir_category ? null : 'k13')
    if (!col) continue // środek trwały (ewidencja ŚT) albo wydatek niebędący kosztem
    const cost = purchaseCost(num(p.net_pln), num(p.vat_pln), p.kpir_category, vatPayer)
    const row = emptyRow({
      ...base,
      description: p.kpir_category === 'goods' ? 'Zakup towarów i materiałów' : p.kpir_category === 'salaries' ? 'Wynagrodzenia' : p.kpir_category === 'purchase_side_costs' ? 'Koszty uboczne zakupu' : 'Pozostałe wydatki',
      [col]: cost.amount,
      notes: cost.note,
    })
    if (p.kpir_category === 'rnd') {
      row.k16 = cost.amount
      row.k16desc = 'Koszty działalności badawczo-rozwojowej'
    }
    if ((p.currency ?? 'PLN') !== 'PLN' && !num(p.exchange_rate)) row.warnings.push('Faktura walutowa bez kursu NBP: kwota nie jest przeliczona na PLN')
    if (p.cost_spread && p.cost_spread !== 'none') row.warnings.push('Koszt rozliczany w czasie: w KPiR ujęto całość w dacie księgowania')
    rows.push(row)
  }

  // ---------- Dokumenty spoza KSeF (paragony, faktury papierowe) ----------
  const { data: docs } = await supabase
    .from('documents')
    .select('id, document_type, file_name, original_file_name, month, doc_date, ai_issue_date, related_invoice_id, ai_net_amount, ai_vat_amount, ai_gross_amount, ai_invoice_number, ai_contractor_name, ai_contractor_nip, amount')
    .eq('company_id', companyId)
    .in('document_type', ['invoice', 'cost_invoice', 'receipt', 'sales_invoice'])
    .is('related_invoice_id', null)
    // Zdjęcie faktury, która jest już w KSeF / w Fakturach sprzedaży, albo dubel – liczy się tylko raz
    .is('duplicate_of', null)
    .is('ksef_invoice_id', null)
    .is('sales_invoice_id', null)
    .or(`and(doc_date.gte.${from},doc_date.lte.${to}),and(doc_date.is.null,month.gte.${year}-01,month.lte.${year}-12)`)
  for (const d of docs ?? []) {
    const date = d.doc_date || d.ai_issue_date || (d.month ? `${d.month}-01` : null)
    if (!inYear(date)) continue
    const sale = d.document_type === 'sales_invoice'
    const net = d.ai_net_amount != null ? num(d.ai_net_amount) : null
    const gross = d.ai_gross_amount != null ? num(d.ai_gross_amount) : d.amount != null ? num(d.amount) : null
    const value = vatPayer ? net : gross ?? net
    const row = emptyRow({
      key: `doc:${d.id}`,
      date: date as string,
      doc: d.ai_invoice_number || d.original_file_name || d.file_name || 'dokument',
      nip: cleanNip(d.ai_contractor_nip) || null,
      country: cleanNip(d.ai_contractor_nip) ? 'PL' : null,
      name: d.ai_contractor_name || 'Kontrahent',
      description: sale ? 'Sprzedaż towarów i usług' : 'Pozostałe wydatki',
      source: 'dokument',
      ...(sale ? { k7: r2(value ?? 0) } : { k13: r2(value ?? 0) }),
    })
    if (value == null) row.warnings.push('Dokument bez odczytanych kwot: uzupełnij kwotę albo dodaj zapis ręczny')
    rows.push(row)
  }

  // ---------- Listy płac ----------
  const { data: payrolls } = await supabase
    .from('payroll_lists')
    .select('id, name, payment_date, pay_period_end, status, total_gross, total_company_contributions')
    .eq('company_id', companyId)
    .neq('status', 'draft')
  for (const p of payrolls ?? []) {
    const date = p.payment_date || p.pay_period_end
    if (!inYear(date)) continue
    const amount = r2(num(p.total_gross) + num(p.total_company_contributions))
    if (!amount) continue
    rows.push(emptyRow({
      key: `pay:${p.id}`,
      date,
      doc: p.name || `Lista płac ${date}`,
      name: 'Pracownicy wg listy płac',
      description: 'Wynagrodzenia brutto i składki pracodawcy',
      k12: amount,
      source: 'place',
      notes: 'Wynagrodzenie jest kosztem w miesiącu wypłaty (albo za który należne, jeśli wypłacone w terminie)',
    }))
  }

  // ---------- Zapisy ręczne ----------
  for (const e of (manualRes.data ?? []) as Record<string, unknown>[]) {
    rows.push(emptyRow({
      key: `man:${e.id}`,
      date: String(e.entry_date),
      doc: String(e.doc_number ?? ''),
      ksef: (e.ksef_number as string) || null,
      nip: (e.counterparty_nip as string) || null,
      country: (e.counterparty_country as string) || null,
      name: String(e.counterparty_name ?? '') || '—',
      address: String(e.counterparty_address ?? ''),
      description: String(e.description ?? ''),
      k7: num(e.k7), k8: num(e.k8), k10: num(e.k10), k11: num(e.k11), k12: num(e.k12), k13: num(e.k13), k15: num(e.k15), k16: num(e.k16),
      k16desc: (e.k16_desc as string) || null,
      notes: (e.notes as string) || null,
      rate: e.ryczalt_rate != null ? num(e.ryczalt_rate) : null,
      source: 'reczny',
    }))
  }

  // ---------- Amortyzacja środków trwałych i WNiP (ewidencja ŚT) ----------
  const { assets } = await loadAssets(companyId)
  const dep = monthlyDepreciation(assets, year)
  for (const [m, d] of Object.entries(dep)) {
    if (!d.taxCost) continue
    const last = new Date(Date.UTC(year, Number(m), 0)).getUTCDate()
    const mm = String(m).padStart(2, '0')
    rows.push(emptyRow({
      key: `dep:${year}-${mm}`,
      date: `${year}-${mm}-${String(last).padStart(2, '0')}`,
      doc: `AM/${mm}/${year}`,
      name: company.name,
      address: company.address,
      description: 'Amortyzacja środków trwałych i WNiP',
      k13: d.taxCost,
      source: 'amortyzacja',
      notes: d.amount !== d.taxCost ? `Odpis ${d.amount.toFixed(2)} zł, kosztem ${d.taxCost.toFixed(2)} zł (limit dla samochodu)` : `Plan amortyzacji: ${d.items.length} poz.`,
    }))
  }

  // ---------- Korekty księgowej, stawki ryczałtu, numeracja ----------
  for (const r of rows) {
    const o = overrides.get(r.key)
    if (o?.excluded) r.excluded = true
    if (r.k7 || r.k8) r.rate = o?.ryczalt_rate ?? r.rate ?? defaultRate
  }
  rows.sort((a, b) => a.date.localeCompare(b.date) || a.source.localeCompare(b.source) || a.doc.localeCompare(b.doc, 'pl', { numeric: true }))
  let lp = 0
  for (const r of rows) if (!r.excluded) r.lp = ++lp

  const months: KpirMonthSum[] = Array.from({ length: 12 }, (_, i) => ({
    month: i + 1, k7: 0, k8: 0, k9: 0, k10: 0, k11: 0, k12: 0, k13: 0, k14: 0, k15: 0, k16: 0, revenue: 0, costs: 0, byRate: {},
  }))
  for (const r of rows) {
    if (r.excluded) continue
    const m = months[Number(r.date.slice(5, 7)) - 1]
    m.k7 += r.k7; m.k8 += r.k8; m.k10 += r.k10; m.k11 += r.k11; m.k12 += r.k12; m.k13 += r.k13; m.k15 += r.k15; m.k16 += r.k16
    if (r.rate != null && (r.k7 || r.k8)) {
      const k = String(r.rate)
      m.byRate[k] = r2((m.byRate[k] ?? 0) + r.k7 + r.k8)
    }
  }
  for (const m of months) {
    for (const k of ['k7', 'k8', 'k10', 'k11', 'k12', 'k13', 'k15', 'k16'] as const) m[k] = r2(m[k])
    m.k9 = r2(m.k7 + m.k8)
    m.k14 = r2(m.k12 + m.k13)
    m.revenue = m.k9
    m.costs = r2(m.k10 + m.k11 + m.k14)
  }

  if (rows.some(r => !r.excluded && !r.address && r.source !== 'place')) {
    warnings.push('Część zapisów nie ma adresu kontrahenta. Księga i JPK_PKPIR wymagają adresu: uzupełnij dane kontrahentów albo pobierz XML faktur z KSeF.')
  }

  return {
    year,
    company,
    settings,
    rows,
    months,
    inventories: ((invRes.data ?? []) as { id: string; inventory_date: string; amount: number; note: string | null }[]).map(i => ({ ...i, amount: num(i.amount) })),
    warnings,
    ready,
  }
}

import { isHomeCurrency } from '@/lib/invoicing/home-currency'
import { readCarSplit, splitVat } from '@/lib/vehicles/car-split'
import { ensureKsefExchangeRatesQuietly } from '@/lib/ksef/exchange-rates'
import { isWdtOnly, wdtTaxPoint } from '@/lib/invoicing/mpp-rate'
import { chunks, fetchAll } from '@/lib/supabase/fetch-all'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { getVatRate } from '@/lib/invoicing/vat'
import { cleanNip } from '@/lib/invoicing/validators'
import { faSummary, round2 } from './fa-summary'
import { mulRound } from '@/lib/utils'
import { loadCashReports } from '@/lib/cash-register/server'
import { CASH_REPORT_TYPE_LABEL, type CashRate } from '@/lib/cash-register/core'
import { outsideKsef } from '@/lib/invoicing/misk-delivery-core'
import { ksefReceiptDay } from '@/lib/closing/tax-dates'
import { badDebtRegisterRows } from '@/lib/vat/bad-debts-server'

/**
 * Rejestry (ewidencje) VAT sprzedaży i zakupów za miesiąc — źródło dla JPK_V7M/K.
 * Sprzedaż: faktury wystawione w aplikacji + faktury sprzedaży pobrane z KSeF (wystawione poza aplikacją)
 * + sprzedaż z kasy fiskalnej (raporty miesięczne / dobowe, dokument RO).
 * Zakupy: faktury z KSeF zaksięgowane jako koszt (z odliczeniem VAT wg kategorii KPiR).
 */

export type TaxDateBasis = 'sale' | 'issue'

export interface VatRow {
  lp: number
  /** zd = zatwierdzona korekta złych długów (art. 89a / 89b), id wiersza vat_bad_debts */
  source: 'app' | 'ksef' | 'kasa' | 'zd'
  id: string
  doc_number: string
  issue_date: string
  /** sprzedaż: data sprzedaży; zakup: data wpływu */
  other_date: string | null
  ksef_number: string | null
  /** oznaczenie dowodu: numer KSeF, BFK (poza KSeF), OFF (tryb offline), DI (inny dokument) */
  mark: 'KSEF' | 'BFK' | 'OFF' | 'DI'
  country: string | null
  counterparty_id: string
  counterparty_name: string
  doc_type: string | null
  gtu: string[]
  /** pola K_10…K_47 (PLN) */
  k: Record<string, number>
  margin?: number
  /** korekta złych długów: relief – data terminu płatności, return – data zapłaty */
  badDebt?: { stage: 'relief' | 'return'; date: string }
  warnings: string[]
  /** dokument w walucie obcej bez kursu: kwoty w ewidencji = 0, JPK nie powstanie, dopóki kurs nie zostanie uzupełniony */
  missingRate?: boolean
}

export interface VatRegister {
  year: number
  month: number
  sales: VatRow[]
  purchases: VatRow[]
  salesTotals: Record<string, number>
  purchaseTotals: Record<string, number>
  taxDue: number
  taxDeductible: number
  warnings: string[]
}

/** Grupa podsumowania FA → pola ewidencji sprzedaży JPK_V7. */
const GROUP_TO_K: Record<string, { net: string[]; vat?: string; warn?: string }> = {
  '1': { net: ['K_19'], vat: 'K_20' },
  '2': { net: ['K_17'], vat: 'K_18' },
  '3': { net: ['K_15'], vat: 'K_16' },
  '6_1': { net: ['K_13'] },
  '6_2': { net: ['K_21'] },
  '6_3': { net: ['K_22'] },
  '7': { net: ['K_10'] },
  '8': { net: ['K_11'] },
  '9': { net: ['K_11', 'K_12'] },
  '10': { net: ['K_11'], warn: 'Odwrotne obciążenie: wykazano jako poza krajem (K_11) — sprawdź z księgową' },
  '4': { net: [], warn: 'Ця ставка не входить до реєстру ПДВ, рядок пропущено' },
  '5': { net: [], warn: 'Ця процедура не входить до реєстру ПДВ, рядок пропущено' },
}

/** Uwaga przy dokumencie walutowym bez kursu: kwoty w walucie nigdy nie idą do JPK jako złotówki. */
export const NO_RATE_WARNING = 'Рахунок у валюті без курсу НБУ: суми не перераховано в гривні (у реєстрі 0)'

/** Dokumenty walutowe bez kursu w ewidencjach – blokują utworzenie pliku JPK. */
export function rowsWithoutRate(regs: VatRegister[]): VatRow[] {
  return regs.flatMap(r => [...r.sales, ...r.purchases]).filter(r => r.missingRate)
}

const add = (k: Record<string, number>, key: string, v: number) => {
  if (!v) return
  k[key] = round2((k[key] ?? 0) + v)
}

export function monthBounds(year: number, month: number) {
  const from = `${year}-${String(month).padStart(2, '0')}-01`
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate()
  const to = `${year}-${String(month).padStart(2, '0')}-${String(last).padStart(2, '0')}`
  return { from, to }
}

function shift(iso: string, days: number) {
  const d = new Date(iso + 'T12:00:00Z')
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}

function counterparty(
  idType: string | null,
  nip: string | null,
  euCode: string | null,
  taxId: string | null,
  country: string | null,
) {
  if (idType === 'NIP' && nip) return { id: cleanNip(nip), country: null as string | null }
  if (idType === 'UE' && taxId) return { id: taxId.replace(/\s/g, ''), country: (euCode || '').toUpperCase() || null }
  if (idType === 'OTHER' && taxId)
    return { id: taxId.trim(), country: country && country !== 'UA' ? country.toUpperCase() : null }
  return { id: 'BRAK', country: null }
}

/**
 * Data ujęcia faktury sprzedaży w ewidencji JPK_V7. Korekta zmniejszająca podstawę lub VAT (in minus) – w okresie
 * wystawienia korekty (art. 29a ust. 13 ustawy o VAT), nawet gdy niesie datę sprzedaży z faktury pierwotnej.
 * Korekta in plus zostaje w okresie faktury pierwotnej (przyczyna istniała w dniu jej wystawienia) – z uwagą.
 */
export function salesTaxDate(
  r: { kind: string | null | undefined; issue_date: string; sale_date: string | null | undefined },
  basis: TaxDateBasis,
  totals: { net: number; vat: number },
  groups: readonly string[] = [],
): { date: string; warning: string | null } {
  // WDT – obowiązek z wystawieniem faktury, najpóźniej 15. dnia miesiąca po dostawie (art. 20 ust. 1),
  // niezależnie od ustawienia firmy (data sprzedaży / wystawienia)
  if (!String(r.kind ?? '').startsWith('KOR') && isWdtOnly(groups))
    return { date: wdtTaxPoint(r.issue_date, r.sale_date), warning: null }
  if (basis === 'issue') return { date: r.issue_date, warning: null }
  const date = r.sale_date || r.issue_date
  if (!String(r.kind ?? '').startsWith('KOR')) return { date, warning: null }
  const minus = totals.net < 0 || (totals.net === 0 && totals.vat < 0)
  if (minus) return { date: r.issue_date, warning: null }
  if (date === r.issue_date) return { date, warning: null }
  return {
    date,
    warning:
      'Korekta in plus ujęta w okresie faktury pierwotnej — jeśli przyczyna korekty powstała później, wykaż ją w okresie wystawienia korekty',
  }
}

export async function buildVatRegister(
  companyId: string,
  year: number,
  month: number,
  basis: TaxDateBasis = 'sale',
): Promise<VatRegister> {
  await ensureKsefExchangeRatesQuietly(companyId)
  const supabase = createServiceRoleClient()
  const { from, to } = monthBounds(year, month)
  const inMonth = (d: string | null | undefined) => !!d && d >= from && d <= to
  const warnings: string[] = []

  // Sprzedaż: faktury z aplikacji
  const own = await fetchAll((a, b) =>
    supabase
      .from('sales_invoices')
      .select(
        'id, kind, number, issue_date, sale_date, currency, exchange_rate, vat_breakdown, buyer_id_type, buyer_nip, buyer_eu_code, buyer_tax_id, buyer_country, buyer_name, ksef_number, ksef_status',
      )
      .eq('company_id', companyId)
      .eq('status', 'issued')
      .neq('kind', 'PRO')
      .gte('issue_date', shift(from, -92))
      .lte('issue_date', shift(to, 92))
      .order('issue_date')
      .order('number')
      .order('id')
      .range(a, b),
  )
  const ownIds = (own ?? []).map(r => r.id)
  // GTU pozycji porcjami (do 1000 identyfikatorów w adresie zapytania zwracało błąd albo ucięty wynik – A2-02)
  const items: { invoice_id: string; gtu: string }[] = []
  for (const part of chunks(ownIds, 200))
    items.push(
      ...(await fetchAll((a, b) =>
        supabase
          .from('sales_invoice_items')
          .select('invoice_id, gtu')
          .in('invoice_id', part)
          .not('gtu', 'is', null)
          .order('id')
          .range(a, b),
      )),
    )
  const gtuBy = new Map<string, Set<string>>()
  for (const it of items ?? []) {
    if (!gtuBy.has(it.invoice_id)) gtuBy.set(it.invoice_id, new Set())
    gtuBy.get(it.invoice_id)!.add(String(it.gtu))
  }

  const sales: VatRow[] = []
  const ownKsef = new Set<string>()
  for (const r of own ?? []) {
    if (r.ksef_number) ownKsef.add(r.ksef_number)
    const brAll = (r.vat_breakdown ?? []) as { net: number; vat: number }[]
    const tax = salesTaxDate(
      r,
      basis,
      {
        net: brAll.reduce((t, b) => t + Number(b.net || 0), 0),
        vat: brAll.reduce((t, b) => t + Number(b.vat || 0), 0),
      },
      ((r.vat_breakdown ?? []) as { rate: string }[]).map(b => getVatRate(b.rate).group),
    )
    const taxDate = tax.date
    if (!inMonth(taxDate)) continue
    // Faktura w procedurze OSS: rozliczana w VIU-DO, nie w JPK_V7
    const br = (r.vat_breakdown ?? []) as { rate: string }[]
    if (br.length && br.every(b => getVatRate(b.rate).group === '5')) continue
    const rate = !isHomeCurrency(r.currency) ? Number(r.exchange_rate) || 0 : 1
    const row: VatRow = {
      lp: 0,
      source: 'app',
      id: r.id,
      doc_number: r.number ?? '',
      issue_date: r.issue_date,
      other_date: r.sale_date && r.sale_date !== r.issue_date ? r.sale_date : null,
      ksef_number: r.ksef_status === 'accepted' ? r.ksef_number : null,
      mark: r.ksef_status === 'accepted' && r.ksef_number ? 'KSEF' : 'BFK',
      ...(() => {
        const c = counterparty(r.buyer_id_type, r.buyer_nip, r.buyer_eu_code, r.buyer_tax_id, r.buyer_country)
        return { counterparty_id: c.id, country: c.country }
      })(),
      counterparty_name: r.buyer_name || 'BRAK',
      doc_type: null,
      gtu: [...(gtuBy.get(r.id) ?? [])].sort(),
      k: {},
      warnings: [],
    }
    if (!isHomeCurrency(r.currency) && !rate) {
      row.warnings.push('Немає курсу валюти')
      row.missingRate = true
    }
    for (const b of (r.vat_breakdown ?? []) as { rate: string; net: number; vat: number; vat_pln?: number }[]) {
      const g = getVatRate(b.rate).group
      if (g === '11') {
        row.margin = round2((row.margin ?? 0) + mulRound(2, Number(b.net), rate))
        continue
      }
      const map = GROUP_TO_K[g]
      if (!map) continue
      if (map.warn) row.warnings.push(map.warn)
      // iloczyn dokładnie (25 × 4,2654 = 106,635 → 106,64; float dawał 106,63)
      const netPln = mulRound(2, Number(b.net), rate)
      const vatPln = isHomeCurrency(r.currency)
        ? Number(b.vat)
        : b.vat_pln != null
          ? round2(Number(b.vat_pln))
          : mulRound(2, Number(b.vat), rate)
      for (const key of map.net) add(row.k, key, netPln)
      if (map.vat) add(row.k, map.vat, vatPln)
    }
    if (tax.warning) row.warnings.push(tax.warning)
    if (r.ksef_status !== 'accepted') row.warnings.push('Faktura nie jest w KSeF (oznaczona BFK)')
    sales.push(row)
  }

  // Sprzedaż: faktury pobrane z KSeF (wystawione poza aplikacją)
  const ksefSales = await fetchAll(
    (a, b) =>
      supabase
        .from('ksef_imported_invoices')
        .select(
          'id, ksef_number, invoice_number, issue_date, buyer_nip, buyer_identifier_type, buyer_identifier_value, buyer_name, net_amount, vat_amount, net_pln, vat_pln, exchange_rate, currency, xml_content, review_status',
        )
        .eq('company_id', companyId)
        .eq('subject_type', 'Subject1')
        .gte('issue_date', shift(from, -92))
        .lte('issue_date', shift(to, 92))
        .order('issue_date')
        .order('id')
        .range(a, b),
    { pageSize: 500 },
  )
  for (const r of ksefSales ?? []) {
    if (r.review_status === 'hidden' || r.review_status === 'rejected') continue
    if (r.ksef_number && ownKsef.has(r.ksef_number)) continue
    const sum = r.xml_content ? faSummary(String(r.xml_content), Number(r.exchange_rate) || null) : null
    const sumNet = Object.values(sum?.groups ?? {}).reduce((t, g) => t + g.net, 0)
    const sumVat = Object.values(sum?.groups ?? {}).reduce((t, g) => t + g.vat, 0)
    const tax = salesTaxDate(
      { kind: sum?.kind, issue_date: r.issue_date, sale_date: sum?.saleDate },
      basis,
      {
        net: sum ? sumNet : Number(r.net_amount ?? 0),
        vat: sum ? sumVat : Number(r.vat_amount ?? 0),
      },
      Object.keys(sum?.groups ?? {}),
    )
    const taxDate = tax.date
    if (!inMonth(taxDate)) continue
    const nip = cleanNip(r.buyer_nip)
    const row: VatRow = {
      lp: 0,
      source: 'ksef',
      id: r.id,
      doc_number: r.invoice_number ?? r.ksef_number ?? '',
      issue_date: r.issue_date,
      other_date: sum?.saleDate && sum.saleDate !== r.issue_date ? sum.saleDate : null,
      ksef_number: r.ksef_number,
      mark: r.ksef_number ? 'KSEF' : 'BFK',
      counterparty_id: nip || sum?.buyerEuVat || sum?.buyerOtherId || r.buyer_identifier_value || 'BRAK',
      country: !nip ? sum?.buyerEuCode || sum?.buyerCountry || null : null,
      counterparty_name: r.buyer_name || 'BRAK',
      doc_type: null,
      gtu: (sum?.gtu ?? []).sort(),
      k: {},
      warnings: [],
    }
    if (tax.warning) row.warnings.push(tax.warning)
    if (sum) {
      for (const [g, v] of Object.entries(sum.groups)) {
        if (g === '11') {
          row.margin = round2((row.margin ?? 0) + v.net)
          continue
        }
        const map = GROUP_TO_K[g]
        if (!map) continue
        if (map.warn) row.warnings.push(map.warn)
        for (const key of map.net) add(row.k, key, v.net)
        if (map.vat) add(row.k, map.vat, v.vat)
      }
    } else {
      // Bez XML: stawkę zgadujemy z proporcji VAT do netto
      // Waluta bez kursu: net_pln to kwota w walucie liczona kursem 1 – nie bierzemy jej
      const noRate = !isHomeCurrency(r.currency) && !Number(r.exchange_rate)
      const net = noRate ? 0 : Number(r.net_pln ?? r.net_amount ?? 0)
      const vat = noRate ? 0 : Number(r.vat_pln ?? r.vat_amount ?? 0)
      const ratio = net ? vat / net : 0
      const g =
        Math.abs(ratio - 0.2) < 0.01
          ? '1'
          : Math.abs(ratio - 0.14) < 0.01
            ? '2'
            : Math.abs(ratio - 0.07) < 0.01
              ? '3'
              : vat === 0
                ? '7'
                : '1'
      const map = GROUP_TO_K[g]
      for (const key of map.net) add(row.k, key, net)
      if (map.vat) add(row.k, map.vat, vat)
      row.warnings.push('Немає файлу рахунку: ставку ПДВ визначено за сумами, перевірте її')
      if (noRate) {
        row.warnings.push(NO_RATE_WARNING)
        row.missingRate = true
      }
    }
    if (
      sum &&
      !isHomeCurrency(sum.currency) &&
      !Number(r.exchange_rate) &&
      !Object.values(sum.groups).some(g => g.net)
    ) {
      row.warnings.push(NO_RATE_WARNING)
      row.missingRate = true
    }
    sales.push(row)
  }

  // Sprzedaż z kasy fiskalnej (raporty, dokument RO)
  // Raport należy do miesiąca, w którym jest dzień sprzedaży (data końca raportu)
  const monthKey = `${year}-${String(month).padStart(2, '0')}`
  const { reports: cash } = await loadCashReports(companyId, { fromMonth: monthKey, toMonth: monthKey }).catch(() => ({
    reports: [],
  }))
  for (const c of [...cash].sort((a, b) => a.date_from.localeCompare(b.date_from))) {
    const row: VatRow = {
      lp: 0,
      source: 'kasa',
      id: c.id,
      doc_number: [
        c.report_number || `Raport ${c.date_from === c.date_to ? c.date_to : `${c.date_from} – ${c.date_to}`}`,
        c.register_number ? `kasa ${c.register_number}` : null,
      ]
        .filter(Boolean)
        .join(', '),
      issue_date: c.date_to,
      other_date: null,
      ksef_number: null,
      mark: 'DI',
      country: null,
      counterparty_id: 'BRAK',
      counterparty_name: `Sprzedaż z kasy rejestrującej (${CASH_REPORT_TYPE_LABEL[c.report_type]})`,
      doc_type: 'RO',
      gtu: [],
      k: {},
      warnings: [],
    }
    const K: Record<CashRate, { net: string; vat?: string }> = {
      '20': { net: 'K_19', vat: 'K_20' },
      '14': { net: 'K_17', vat: 'K_18' },
      '7': { net: 'K_15', vat: 'K_16' },
      '0': { net: 'K_13' },
      zw: { net: 'K_10' },
    }
    for (const l of c.vat_breakdown) {
      const map = K[l.rate]
      add(row.k, map.net, l.net)
      if (map.vat) add(row.k, map.vat, l.vat)
    }
    if (c.status === 'to_verify')
      row.warnings.push(`Продаж із каси на перевірку${c.verification_note ? `: ${c.verification_note}` : ''}`)
    sales.push(row)
  }
  if (cash.length && sales.some(r => r.source !== 'kasa' && r.counterparty_id === 'BRAK')) {
    warnings.push(
      'Є продаж із каси і рахунки для осіб без коду. Рахунки до чеків уже є у звіті каси: перевірте, щоб не врахувати продаж двічі.',
    )
  }

  // Zakupy: faktury z KSeF zaksięgowane jako koszt. VAT naliczony najwcześniej w miesiącu otrzymania faktury
  // (nadanie numeru KSeF, art. 86 ust. 10b pkt 1;, B2): faktura z 30.12 z numerem KSeF z 4.01 trafia
  // do K_43 za styczeń, choć koszt (KPiR) zostaje w grudniu. Samonaliczenie (import usług, „oo”) – wg księgowania.
  const PURCHASE_COLS =
    'id, ksef_number, invoice_number, issue_date, sale_date, acquisition_date, invoicing_date, imported_at, created_at, booking_date, seller_nip, seller_name, net_amount, vat_amount, net_pln, vat_pln, exchange_rate, currency, xml_content, kpir_category, vat_deduction, car_split, origin'
  const purchaseQuery = () =>
    supabase
      .from('ksef_imported_invoices')
      .select(PURCHASE_COLS)
      .eq('company_id', companyId)
      .eq('subject_type', 'Subject2')
      .eq('booking_type', 'cost')
  const bookedInMonth = await fetchAll(
    (a, b) =>
      purchaseQuery().gte('booking_date', from).lte('booking_date', to).order('booking_date').order('id').range(a, b),
    { pageSize: 500 },
  )
  // zaksięgowane na wcześniejszy miesiąc, a otrzymane (numer KSeF) w tym – margines dnia na strefę czasową
  const receivedInMonth = await fetchAll(
    (a, b) =>
      purchaseQuery()
        .lt('booking_date', from)
        .gte('acquisition_date', shiftDay(from, -1))
        .lte('acquisition_date', `${shiftDay(to, 1)}T23:59:59Z`)
        .order('booking_date')
        .order('id')
        .range(a, b),
    { pageSize: 500 },
  )
  const purchaseVatDay = (r: Record<string, unknown>) =>
    reverseChargeRow(r as Parameters<typeof reverseChargeRow>[0])
      ? String(r.booking_date ?? '').slice(0, 10)
      : maxDay(String(r.booking_date ?? '').slice(0, 10), ksefReceiptDay(r as Record<string, string | null>))
  const seen = new Set<string>()
  const purchasesRaw = [...(bookedInMonth ?? []), ...(receivedInMonth ?? [])].filter(r => {
    if (seen.has(String(r.id))) return false
    seen.add(String(r.id))
    const d = purchaseVatDay(r as Record<string, unknown>)
    return d >= from && d <= to
  })
  const purchases: VatRow[] = []
  for (const r of purchasesRaw ?? []) {
    const deduction = r.vat_deduction === '0' ? 0 : r.vat_deduction === '50' ? 0.5 : 1
    if (!deduction) continue
    let net = Number(r.net_amount ?? 0)
    let vat = Number(r.vat_amount ?? 0)
    const row: VatRow = {
      lp: 0,
      source: 'ksef',
      id: r.id,
      doc_number: r.invoice_number ?? (outsideKsef(r.origin) ? '' : r.ksef_number) ?? '',
      issue_date: r.issue_date,
      other_date:
        purchaseVatDay(r as Record<string, unknown>) ||
        (r.booking_date ?? (r.acquisition_date ? String(r.acquisition_date).slice(0, 10) : null)),
      // Faktura / paragon ze zdjęcia (poza KSeF): oznaczenie BFK, bez numeru KSeF
      ksef_number: outsideKsef(r.origin) ? null : r.ksef_number,
      // Faktura dostarczona z MiSK (sprzedawca nie wysłał jej do KSeF) – też poza KSeF
      mark: outsideKsef(r.origin) ? 'BFK' : r.ksef_number ? 'KSEF' : 'DI',
      counterparty_id: cleanNip(r.seller_nip) || 'BRAK',
      country: null,
      counterparty_name: r.seller_name || 'BRAK',
      doc_type: null,
      gtu: [],
      k: {},
      warnings: [],
    }
    if (!isHomeCurrency(r.currency)) {
      const sum = r.xml_content ? faSummary(String(r.xml_content), Number(r.exchange_rate) || null) : null
      if (sum) {
        net = round2(Object.values(sum.groups).reduce((t, v) => t + v.net, 0))
        vat = round2(Object.values(sum.groups).reduce((t, v) => t + v.vat, 0))
        if (!Number(r.exchange_rate) && net === 0 && Number(r.net_amount)) row.missingRate = true
      } else if (Number(r.exchange_rate)) {
        net = Number(r.net_pln ?? 0)
        vat = Number(r.vat_pln ?? 0)
      } else {
        // Kwoty w walucie nie mogą trafić do rejestru jako hrywny
        net = 0
        vat = 0
        row.missingRate = true
      }
      if (row.missingRate) row.warnings.push(NO_RATE_WARNING)
    }
    const vatDay = purchaseVatDay(r as Record<string, unknown>)
    if (r.booking_date && vatDay > String(r.booking_date).slice(0, 10))
      row.warnings.push(
        `VAT odliczony w miesiącu otrzymania faktury z KSeF (${vatDay}); koszt zaksięgowany ${String(r.booking_date).slice(0, 10)}`,
      )
    const fixed = r.kpir_category === 'fixed_asset'
    const split = readCarSplit(r.car_split)
    const part = split ? splitVat(split, net, vat) : null
    add(row.k, fixed ? 'K_40' : 'K_42', part ? part.net : net)
    add(row.k, fixed ? 'K_41' : 'K_43', part ? part.vat : round2(vat * deduction))
    if (split) row.warnings.push('Рахунок розподілено між авто: ПДВ пораховано окремо для кожної частини')
    else if (deduction < 1) row.warnings.push('Податковий кредит 50% (авто для бізнесу й особистих поїздок)')
    purchases.push(row)
  }

  // Samonaliczenie VAT: zakup z odwrotnym obciążeniem – VAT należny w ewidencji sprzedaży
  // (krajowe „oo” → K_31/K_32, sprzedawca zagraniczny → import usług art. 28b K_29/K_30) i naliczony w zakupach
  for (const r of purchasesRaw ?? []) {
    const rc = reverseChargeRow(r)
    if (!rc) continue
    sales.push(rc.sale)
    const p = purchases.find(x => x.id === r.id)
    const deduction = r.vat_deduction === '0' ? 0 : r.vat_deduction === '50' ? 0.5 : 1
    const split = readCarSplit(r.car_split)
    if (p && deduction)
      add(
        p.k,
        r.kpir_category === 'fixed_asset' ? 'K_41' : 'K_43',
        split ? splitVat(split, Number(r.net_pln ?? r.net_amount ?? 0), rc.vat).vat : round2(rc.vat * deduction),
      )
    if (p) p.warnings.push(RC_PURCHASE_NOTE)
  }

  // Zatwierdzone korekty złych długów: osobne wiersze ewidencji, po jednym na fakturę
  const debts = await badDebtRegisterRows(companyId, monthKey)
  sales.push(...debts.sales)
  purchases.push(...debts.purchases)

  sales.forEach((r, i) => (r.lp = i + 1))
  purchases.forEach((r, i) => (r.lp = i + 1))
  const totals = (rows: VatRow[]) => {
    const t: Record<string, number> = {}
    for (const r of rows) for (const [k, v] of Object.entries(r.k)) add(t, k, v)
    return t
  }
  const salesTotals = totals(sales)
  const purchaseTotals = totals(purchases)
  const taxDue = round2(
    ['K_16', 'K_18', 'K_20', 'K_24', 'K_26', 'K_28', 'K_30', 'K_32', 'K_33', 'K_34'].reduce(
      (s, k) => s + (salesTotals[k] ?? 0),
      0,
    ) - ['K_35', 'K_36', 'K_360'].reduce((s, k) => s + (salesTotals[k] ?? 0), 0),
  )
  const taxDeductible = round2(
    ['K_41', 'K_43', 'K_44', 'K_45', 'K_46', 'K_47'].reduce((s, k) => s + (purchaseTotals[k] ?? 0), 0),
  )
  const noRate = [...sales, ...purchases].filter(r => r.missingRate).length
  if (noRate) warnings.push(`Документів у валюті без курсу НБУ: ${noRate}. У реєстрі вони мають 0 грн, вкажіть курс`)
  if ([...sales, ...purchases].some(r => r.source !== 'zd' && r.warnings.length))
    warnings.push('Деякі рядки мають зауваження: перевірте їх перед поданням декларації')
  return { year, month, sales, purchases, salesTotals, purchaseTotals, taxDue, taxDeductible, warnings }
}

/** Stawka samonaliczenia, gdy faktura jej nie podaje: krajowa podstawowa (odwrotne obciążenie jest zwykle na 20%). */
const RC_RATE = 0.2
/** Krajowe stawki procentowe, które mogą stać w P_12 pozycji (przy „oo” / „np” faktura stawki nie podaje). */
const RC_LINE_RATES: Record<string, number> = { '20': 0.2, '14': 0.14, '7': 0.07 }

/**
 * B5: stawka samonaliczenia z pozycji faktury, gdy wszystkie pozycje mają tę samą krajową stawkę procentową;
 * inaczej (pozycje „oo”, „np”, różne stawki) – 20% z uwagą do sprawdzenia.
 */
export function reverseChargeRate(lineRates: readonly string[]): { rate: number; fromLines: boolean } {
  const known = lineRates.map(r => RC_LINE_RATES[r.replace('%', '').trim()])
  if (known.length && known.every(r => r !== undefined && r === known[0])) return { rate: known[0]!, fromLines: true }
  return { rate: RC_RATE, fromLines: false }
}
const RC_PURCHASE_NOTE = 'Послуги нерезидента: податковий кредит дорівнює податковому зобов’язанню, вказаному в продажу'

/**
 * Wiersz ewidencji sprzedaży z VAT należnym od zakupu z odwrotnym obciążeniem (art. 17 ust. 1 pkt 4, 7, 8 ustawy
 * o VAT). Rozpoznanie: XML zakupu z Adnotacje/P_18 = 1 albo pozycjami „oo” (P_13_10). Netto w PLN jak w zakupach.
 */
export function reverseChargeRow(r: {
  id: string
  ksef_number?: string | null
  invoice_number?: string | null
  issue_date: string
  booking_date?: string | null
  seller_nip?: string | null
  seller_name?: string | null
  net_amount?: number | string | null
  net_pln?: number | string | null
  exchange_rate?: number | string | null
  currency?: string | null
  xml_content?: string | null
  origin?: string | null
}): { sale: VatRow; net: number; vat: number } | null {
  if (!r.xml_content) return null
  const sum = faSummary(String(r.xml_content), Number(r.exchange_rate) || null)
  if (!sum?.reverseCharge) return null
  const foreignCur = !isHomeCurrency(r.currency)
  const xmlNet = round2(Object.values(sum.groups).reduce((t, g) => t + g.net, 0))
  const net = foreignCur
    ? Number(r.exchange_rate)
      ? xmlNet || Number(r.net_pln ?? 0)
      : 0
    : xmlNet || Number(r.net_amount ?? 0)
  const rcRate = reverseChargeRate(sum.lineRates ?? [])
  const vat = round2(net * rcRate.rate)
  const foreignSeller = !!(sum.sellerEuCode || sum.sellerCountry)
  const [kNet, kVat] = foreignSeller ? ['K_29', 'K_30'] : ['K_31', 'K_32']
  const warnings = [
    foreignSeller
      ? 'Samonaliczenie VAT: zakup od sprzedawcy zagranicznego z odwrotnym obciążeniem wykazany jako import usług (K_29/K_30) – jeśli to towary z UE (WNT), księgowa przenosi go do K_23/K_24'
      : 'Samonaliczenie VAT: zakup krajowy z odwrotnym obciążeniem (K_31/K_32)',
    rcRate.fromLines
      ? `VAT należny policzony stawką ${Math.round(rcRate.rate * 100)}% z pozycji faktury`
      : 'VAT należny policzony stawką 20% – sprawdź stawkę właściwą dla towaru lub usługi',
  ]
  if (foreignCur && !Number(r.exchange_rate)) warnings.push(NO_RATE_WARNING)
  const k: Record<string, number> = {}
  add(k, kNet, net)
  add(k, kVat, vat)
  const sale: VatRow = {
    lp: 0,
    source: 'ksef',
    id: r.id,
    doc_number: r.invoice_number ?? (outsideKsef(r.origin) ? '' : r.ksef_number) ?? '',
    issue_date: r.issue_date,
    other_date: r.booking_date ?? null,
    ksef_number: outsideKsef(r.origin) ? null : (r.ksef_number ?? null),
    mark: outsideKsef(r.origin) ? 'BFK' : r.ksef_number ? 'KSEF' : 'DI',
    counterparty_id: foreignSeller
      ? (sum.sellerVatId ?? 'BRAK').replace(/^[A-Z]{2}/, '') || 'BRAK'
      : cleanNip(r.seller_nip) || 'BRAK',
    country: foreignSeller ? sum.sellerEuCode || sum.sellerCountry : null,
    counterparty_name: r.seller_name || 'BRAK',
    doc_type: null,
    gtu: [],
    k,
    warnings,
  }
  return { sale, net, vat }
}

/** Dzień przesunięty o n dni (YYYY-MM-DD). */
function shiftDay(d: string, n: number): string {
  const t = new Date(`${d}T00:00:00Z`)
  t.setUTCDate(t.getUTCDate() + n)
  return t.toISOString().slice(0, 10)
}

const maxDay = (a: string, b: string) => (a > b ? a : b)

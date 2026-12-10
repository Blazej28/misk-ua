import { ensureKsefExchangeRatesQuietly } from '@/lib/ksef/exchange-rates'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { getVatRate } from '@/lib/invoicing/vat'
import { cleanNip } from '@/lib/invoicing/validators'
import { faSummary, round2 } from './fa-summary'
import { loadCashReports } from '@/lib/cash-register/server'
import { CASH_REPORT_TYPE_LABEL, type CashRate } from '@/lib/cash-register/core'
import { outsideKsef } from '@/lib/invoicing/misk-delivery-core'

/**
 * Rejestry (ewidencje) VAT sprzedaży i zakupów za miesiąc — źródło dla JPK_V7M/K.
 * Sprzedaż: faktury wystawione w aplikacji + faktury sprzedaży pobrane z KSeF (wystawione poza aplikacją)
 * + sprzedaż z kasy fiskalnej (raporty miesięczne / dobowe, dokument RO).
 * Zakupy: faktury z KSeF zaksięgowane jako koszt (z odliczeniem VAT wg kategorii KPiR).
 */

export type TaxDateBasis = 'sale' | 'issue'

export interface VatRow {
  lp: number
  source: 'app' | 'ksef' | 'kasa'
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
  warnings: string[]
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
  '4': { net: [], warn: 'Stawka ryczałtu taxi (4%/3%) nie trafia do ewidencji JPK_V7 — pominięto' },
  '5': { net: [], warn: 'Procedura OSS nie trafia do JPK_V7 (rozliczana w VIU-DO) — pominięto' },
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

function counterparty(idType: string | null, nip: string | null, euCode: string | null, taxId: string | null, country: string | null) {
  if (idType === 'NIP' && nip) return { id: cleanNip(nip), country: null as string | null }
  if (idType === 'UE' && taxId) return { id: taxId.replace(/\s/g, ''), country: (euCode || '').toUpperCase() || null }
  if (idType === 'OTHER' && taxId) return { id: taxId.trim(), country: country && country !== 'PL' ? country.toUpperCase() : null }
  return { id: 'BRAK', country: null }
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

  // ---------- Sprzedaż: faktury z aplikacji ----------
  const { data: own } = await supabase
    .from('sales_invoices')
    .select('id, kind, number, issue_date, sale_date, currency, exchange_rate, vat_breakdown, buyer_id_type, buyer_nip, buyer_eu_code, buyer_tax_id, buyer_country, buyer_name, ksef_number, ksef_status')
    .eq('company_id', companyId)
    .eq('status', 'issued')
    .neq('kind', 'PRO')
    .gte('issue_date', shift(from, -92))
    .lte('issue_date', shift(to, 92))
    .order('issue_date')
    .order('number')
  const ownIds = (own ?? []).map(r => r.id)
  const { data: items } = ownIds.length
    ? await supabase.from('sales_invoice_items').select('invoice_id, gtu').in('invoice_id', ownIds).not('gtu', 'is', null)
    : { data: [] as { invoice_id: string; gtu: string }[] }
  const gtuBy = new Map<string, Set<string>>()
  for (const it of items ?? []) {
    if (!gtuBy.has(it.invoice_id)) gtuBy.set(it.invoice_id, new Set())
    gtuBy.get(it.invoice_id)!.add(String(it.gtu))
  }

  const sales: VatRow[] = []
  const ownKsef = new Set<string>()
  for (const r of own ?? []) {
    if (r.ksef_number) ownKsef.add(r.ksef_number)
    const taxDate = basis === 'issue' ? r.issue_date : r.sale_date || r.issue_date
    if (!inMonth(taxDate)) continue
    // Faktura w procedurze OSS: rozliczana w VIU-DO, nie w JPK_V7
    const br = (r.vat_breakdown ?? []) as { rate: string }[]
    if (br.length && br.every(b => getVatRate(b.rate).group === '5')) continue
    const rate = r.currency !== 'PLN' ? Number(r.exchange_rate) || 0 : 1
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
    if (r.currency !== 'PLN' && !rate) row.warnings.push('Brak kursu waluty')
    for (const b of (r.vat_breakdown ?? []) as { rate: string; net: number; vat: number; vat_pln?: number }[]) {
      const g = getVatRate(b.rate).group
      if (g === '11') {
        row.margin = round2((row.margin ?? 0) + round2(Number(b.net) * rate))
        continue
      }
      const map = GROUP_TO_K[g]
      if (!map) continue
      if (map.warn) row.warnings.push(map.warn)
      const netPln = round2(Number(b.net) * rate)
      const vatPln = r.currency !== 'PLN' ? round2(Number(b.vat_pln ?? Number(b.vat) * rate)) : Number(b.vat)
      for (const key of map.net) add(row.k, key, netPln)
      if (map.vat) add(row.k, map.vat, vatPln)
    }
    if (r.ksef_status !== 'accepted') row.warnings.push('Faktura nie jest w KSeF (oznaczona BFK)')
    sales.push(row)
  }

  // ---------- Sprzedaż: faktury pobrane z KSeF (wystawione poza aplikacją) ----------
  const { data: ksefSales } = await supabase
    .from('ksef_imported_invoices')
    .select('id, ksef_number, invoice_number, issue_date, buyer_nip, buyer_identifier_type, buyer_identifier_value, buyer_name, net_amount, vat_amount, net_pln, vat_pln, exchange_rate, currency, xml_content, review_status')
    .eq('company_id', companyId)
    .eq('subject_type', 'Subject1')
    .gte('issue_date', shift(from, -92))
    .lte('issue_date', shift(to, 92))
    .order('issue_date')
  for (const r of ksefSales ?? []) {
    if (r.review_status === 'hidden' || r.review_status === 'rejected') continue
    if (r.ksef_number && ownKsef.has(r.ksef_number)) continue
    const sum = r.xml_content ? faSummary(String(r.xml_content), Number(r.exchange_rate) || null) : null
    const taxDate = basis === 'issue' ? r.issue_date : sum?.saleDate || r.issue_date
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
      const net = Number(r.net_pln ?? r.net_amount ?? 0)
      const vat = Number(r.vat_pln ?? r.vat_amount ?? 0)
      const ratio = net ? vat / net : 0
      const g = Math.abs(ratio - 0.23) < 0.01 ? '1' : Math.abs(ratio - 0.08) < 0.01 ? '2' : Math.abs(ratio - 0.05) < 0.01 ? '3' : vat === 0 ? '7' : '1'
      const map = GROUP_TO_K[g]
      for (const key of map.net) add(row.k, key, net)
      if (map.vat) add(row.k, map.vat, vat)
      row.warnings.push('Brak XML faktury — stawkę VAT ustalono z proporcji kwot; pobierz XML, żeby mieć pewność')
      if ((r.currency ?? 'PLN') !== 'PLN' && !Number(r.exchange_rate)) row.warnings.push('Faktura walutowa bez kursu NBP — kwoty nie są przeliczone na PLN')
    }
    if (sum && sum.currency !== 'PLN' && !Number(r.exchange_rate) && !Object.values(sum.groups).some(g => g.net)) {
      row.warnings.push('Faktura walutowa bez kursu NBP — kwoty nie są przeliczone na PLN')
    }
    sales.push(row)
  }

  // ---------- Sprzedaż z kasy fiskalnej (raporty, dokument RO) ----------
  // Raport należy do miesiąca, w którym jest dzień sprzedaży (data końca raportu)
  const monthKey = `${year}-${String(month).padStart(2, '0')}`
  const { reports: cash } = await loadCashReports(companyId, { fromMonth: monthKey, toMonth: monthKey }).catch(() => ({ reports: [] }))
  for (const c of [...cash].sort((a, b) => a.date_from.localeCompare(b.date_from))) {
    const row: VatRow = {
      lp: 0,
      source: 'kasa',
      id: c.id,
      doc_number: [c.report_number || `Raport ${c.date_from === c.date_to ? c.date_to : `${c.date_from} – ${c.date_to}`}`, c.register_number ? `kasa ${c.register_number}` : null]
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
    const K: Record<CashRate, { net: string; vat?: string }> = { '23': { net: 'K_19', vat: 'K_20' }, '8': { net: 'K_17', vat: 'K_18' }, '5': { net: 'K_15', vat: 'K_16' }, '0': { net: 'K_13' }, zw: { net: 'K_10' } }
    for (const l of c.vat_breakdown) {
      const map = K[l.rate]
      add(row.k, map.net, l.net)
      if (map.vat) add(row.k, map.vat, l.vat)
    }
    if (c.status === 'to_verify') row.warnings.push(`Sprzedaż z kasy do sprawdzenia${c.verification_note ? `: ${c.verification_note}` : ''}`)
    sales.push(row)
  }
  if (cash.length && sales.some(r => r.source !== 'kasa' && r.counterparty_id === 'BRAK')) {
    warnings.push('Jest sprzedaż z kasy i faktury dla osób bez NIP. Faktury wystawione do paragonów są już w raporcie z kasy: księgowa powinna je wykazać jako FP albo odjąć, żeby nie liczyć sprzedaży dwa razy.')
  }

  // ---------- Zakupy: faktury z KSeF zaksięgowane jako koszt ----------
  const { data: purchasesRaw } = await supabase
    .from('ksef_imported_invoices')
    .select('id, ksef_number, invoice_number, issue_date, acquisition_date, booking_date, seller_nip, seller_name, net_amount, vat_amount, net_pln, vat_pln, exchange_rate, currency, xml_content, kpir_category, vat_deduction, origin')
    .eq('company_id', companyId)
    .eq('subject_type', 'Subject2')
    .eq('booking_type', 'cost')
    .gte('booking_date', from)
    .lte('booking_date', to)
    .order('booking_date')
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
      other_date: r.booking_date ?? (r.acquisition_date ? String(r.acquisition_date).slice(0, 10) : null),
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
    if ((r.currency ?? 'PLN') !== 'PLN') {
      const sum = r.xml_content ? faSummary(String(r.xml_content), Number(r.exchange_rate) || null) : null
      if (sum) {
        net = round2(Object.values(sum.groups).reduce((t, v) => t + v.net, 0))
        vat = round2(Object.values(sum.groups).reduce((t, v) => t + v.vat, 0))
      } else if (Number(r.exchange_rate)) {
        net = Number(r.net_pln ?? 0)
        vat = Number(r.vat_pln ?? 0)
      } else row.warnings.push('Faktura walutowa bez kursu NBP — kwoty nie są przeliczone na PLN')
    }
    const fixed = r.kpir_category === 'fixed_asset'
    add(row.k, fixed ? 'K_40' : 'K_42', net)
    add(row.k, fixed ? 'K_41' : 'K_43', round2(vat * deduction))
    if (deduction < 1) row.warnings.push('Odliczenie 50% VAT (pojazd mieszany)')
    purchases.push(row)
  }

  sales.forEach((r, i) => (r.lp = i + 1))
  purchases.forEach((r, i) => (r.lp = i + 1))
  const totals = (rows: VatRow[]) => {
    const t: Record<string, number> = {}
    for (const r of rows) for (const [k, v] of Object.entries(r.k)) add(t, k, v)
    return t
  }
  const salesTotals = totals(sales)
  const purchaseTotals = totals(purchases)
  const taxDue = round2(['K_16', 'K_18', 'K_20', 'K_24', 'K_26', 'K_28', 'K_30', 'K_32', 'K_33', 'K_34'].reduce((s, k) => s + (salesTotals[k] ?? 0), 0) - ['K_35', 'K_36', 'K_360'].reduce((s, k) => s + (salesTotals[k] ?? 0), 0))
  const taxDeductible = round2(['K_41', 'K_43', 'K_44', 'K_45', 'K_46', 'K_47'].reduce((s, k) => s + (purchaseTotals[k] ?? 0), 0))
  if (sales.some(r => r.warnings.length) || purchases.some(r => r.warnings.length))
    warnings.push('Niektóre pozycje mają uwagi — sprawdź je przed wysłaniem JPK')
  return { year, month, sales, purchases, salesTotals, purchaseTotals, taxDue, taxDeductible, warnings }
}

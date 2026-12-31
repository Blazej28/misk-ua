/**
 * JPK_ST_KR(1): ewidencja środków trwałych i WNiP podmiotów prowadzących księgi rachunkowe
 * (przekazywana razem z JPK_KR_PD po zakończeniu roku, art. 9 ust. 1c ustawy o CIT).
 * Schemat: http://jpk.mf.gov.pl/wzor/2024/04/24/04242/ (kodSystemowy „JPK_ST_KR (1)”, wersjaSchemy 1-0).
 *
 * Każdy składnik (ST albo WNiP, bez wyposażenia) w ewidencji w danym roku to jeden element ST_KR z polami E_1…E_32:
 * dane nabycia, metoda i stawka podatkowa (E_9–E_20), wartości i odpisy rachunkowe (E_21–E_27), wykreślenie (E_28–E_31).
 * Funkcje są czyste (bez bazy), dane dostarcza trasa /api/ksiegowosc/jpk-st-kr.
 */

import { bookInput, dualPlan, type AssetInput, type DepreciationMethod } from '@/lib/assets/depreciation'
import { JPK_KR_PD_ETD, cleanNip, el, jpkAdresPol, tok, type JpkKrSettings, type JpkKrSubject } from './jpk-kr-pd'
import { round2 } from '@/lib/utils'

export const JPK_ST_KR_NS = 'http://jpk.mf.gov.pl/wzor/2024/04/24/04242/'

export const ACQUISITION_TYPES: Record<string, string> = {
  F: 'faktura VAT',
  S: 'umowa sprzedaży',
  D: 'darowizna',
  N: 'wkład niepieniężny',
  W: 'wytworzenie',
  I: 'inne',
}
export const DISPOSAL_TYPES: Record<string, string> = {
  S: 'sprzedaż',
  X: 'niedobór',
  K: 'kradzież',
  D: 'darowizna',
  N: 'wkład niepieniężny',
  A: 'przekwalifikowanie do innej grupy aktywów',
  I: 'inne (np. likwidacja fizyczna)',
}

const METHOD: Record<DepreciationMethod, string> = { linear: 'L', degressive: 'D', one_time: 'J', none: 'X' }
const FREQ: Record<DepreciationMethod, string> = { linear: 'M', degressive: 'M', one_time: 'J', none: 'X' }

export interface JpkStAsset extends AssetInput {
  kind: 'st' | 'wnip' | 'wyp'
  inventory_number?: string | null
  kst?: string | null
  acquisition_date?: string | null
  document_number?: string | null
  ksef_invoice_id?: string | null
  liquidation_reason?: string | null
  acquisition_type?: string | null
  disposal_type?: string | null
  disposal_document?: string | null
  disposal_ksef?: string | null
}

export interface JpkStInput {
  subject: JpkKrSubject
  settings: JpkKrSettings
  year: number
  fiscalFrom?: string
  fiscalTo?: string
  purpose?: 1 | 2
  assets: JpkStAsset[]
  now?: Date
}

export interface JpkStRow {
  id: string
  name: string
  inventory: string
  taxYear: number
  taxTotal: number
  bookYear: number
  bookTotal: number
  nkup: number
  disposed: string | null
}

export interface JpkStResult {
  xml: string
  rows: JpkStRow[]
  warnings: string[]
}

const amt = (n: number) => round2(n).toFixed(2)
const pct = (n: number) => String(round2(n))
const KSEF_RE =
  /^([1-9]((\d[1-9])|([1-9]\d))\d{7}|M\d{9}|[A-Z]{3}\d{7})-(20[2-9][0-9]|2[1-9][0-9]{2}|[3-9][0-9]{3})(0[1-9]|1[0-2])(0[1-9]|[1-2][0-9]|3[0-1])-([0-9A-F]{6})-?([0-9A-F]{6})-([0-9A-F]{2})$/

/** Składniki ewidencji w roku: ST i WNiP przyjęte do końca roku i niewykreślone przed jego początkiem. */
export function assetsInYear<T extends JpkStAsset>(assets: T[], from: string, to: string): T[] {
  return assets.filter(
    a =>
      a.kind !== 'wyp' &&
      a.commissioning_date &&
      a.commissioning_date <= to &&
      (!a.liquidation_date || a.liquidation_date >= from),
  )
}

/** Roczna kwota odpisu wg stawki (E_10B / E_25B); przy jednorazowej – kwota odpisu jednorazowego. */
function annual(a: AssetInput, value: number): number {
  if (a.method === 'one_time') return round2(value - (Number(a.opening_depreciation) || 0))
  if (a.method === 'none') return 0
  return round2((value * (Number(a.rate) || 0)) / 100)
}

export function buildJpkStKr(input: JpkStInput): JpkStResult {
  const { subject, settings: s, year } = input
  const from = input.fiscalFrom ?? `${year}-01-01`
  const to = input.fiscalTo ?? `${year}-12-31`
  const warnings: string[] = []
  const rows: JpkStRow[] = []
  const items = assetsInYear(input.assets, from, to).sort(
    (a, b) => a.commissioning_date.localeCompare(b.commissioning_date) || a.name.localeCompare(b.name),
  )
  const endMonth = to.slice(0, 7)

  const body = items
    .map((a, i) => {
      const plan = dualPlan(a, endMonth)
      const inYear = plan.filter(e => e.month >= from.slice(0, 7) && e.month <= endMonth)
      const last = plan.at(-1)
      const improvements = round2(
        (a.improvements ?? []).filter(x => x.change_date <= to).reduce((t, x) => t + (Number(x.amount) || 0), 0),
      )
      const value = round2(a.initial_value + improvements)
      const book = bookInput(a)
      const taxYear = round2(inYear.reduce((t, e) => t + e.tax, 0))
      const taxCostYear = round2(inYear.reduce((t, e) => t + e.taxCost, 0))
      const bookYear = round2(inYear.reduce((t, e) => t + e.book, 0))
      const taxTotal = round2(last?.taxAccumulated ?? (Number(a.opening_depreciation) || 0))
      const bookTotal = round2(last?.bookAccumulated ?? (Number(book.opening_depreciation) || 0))
      const nkup = round2(Math.max(0, taxYear - taxCostYear))
      const disposed = a.liquidation_date && a.liquidation_date <= to ? a.liquidation_date : null
      const inv = tok(a.inventory_number) || `${a.kind === 'wnip' ? 'WNiP' : 'ST'}/${i + 1}`
      if (!tok(a.inventory_number)) warnings.push(`„${a.name}”: brak numeru inwentarzowego, w pliku ${inv}`)
      if (!tok(a.document_number)) warnings.push(`„${a.name}”: brak numeru dokumentu przyjęcia (OT), w pliku OT/${inv}`)
      const acq =
        a.acquisition_type && ACQUISITION_TYPES[a.acquisition_type]
          ? a.acquisition_type
          : a.ksef_invoice_id || tok(a.document_number)
            ? 'F'
            : 'I'
      const acquired = a.acquisition_date || a.commissioning_date
      rows.push({ id: a.id, name: a.name, inventory: inv, taxYear, taxTotal, bookYear, bookTotal, nkup, disposed })

      let disposal = ''
      if (disposed) {
        const type = a.disposal_type && DISPOSAL_TYPES[a.disposal_type] ? a.disposal_type : 'I'
        if (!a.disposal_type) warnings.push(`„${a.name}”: wykreślony ${disposed} bez przyczyny, w pliku „inne”`)
        const doc = tok(a.disposal_document) || tok(a.liquidation_reason) || `LT/${inv}`
        const ksef = String(a.disposal_ksef ?? '').trim()
        if (ksef && !KSEF_RE.test(ksef)) warnings.push(`„${a.name}”: numer KSeF zbycia ma zły format, pominięty`)
        disposal =
          el('E_28', disposed) +
          el('E_29', type) +
          el('E_30', doc) +
          (ksef && KSEF_RE.test(ksef) ? `<KSeF>${el('E_31', ksef)}</KSeF>` : '')
      }

      return (
        '<ST_KR>' +
        el('E_1', inv) +
        el(a.kind === 'wnip' ? 'E_3' : 'E_2', acquired) +
        el('E_4', a.commissioning_date) +
        el('E_5', tok(a.document_number) || `OT/${inv}`) +
        el('E_6', acq) +
        el('E_7', tok(a.name)) +
        el('E_8', tok(a.kst)) +
        el('E_9_1', METHOD[a.method] ?? 'I') +
        el('E_10A', pct(a.method === 'one_time' ? 100 : Number(a.rate) || 0)) +
        el('E_10B', amt(annual(a, value))) +
        el('E_12', amt(a.initial_value)) +
        (improvements ? el('E_15', amt(improvements)) : '') +
        (Number(a.opening_depreciation) > 0 ? el('E_16', amt(Number(a.opening_depreciation))) : '') +
        el('E_17', FREQ[a.method] ?? 'I') +
        (nkup ? el('E_18', amt(nkup)) : '') +
        el('E_19', amt(taxYear)) +
        el('E_20', amt(taxTotal)) +
        el('E_21', amt(a.initial_value)) +
        (improvements ? el('E_24', amt(improvements)) : '') +
        el('E_25A', pct(book.method === 'one_time' ? 100 : Number(book.rate) || 0)) +
        el('E_25B', amt(annual(book, value))) +
        el('E_26', amt(bookYear)) +
        el('E_27', amt(bookTotal)) +
        disposal +
        el('E_32', '2') +
        '</ST_KR>'
      )
    })
    .join('')

  if (!items.length) warnings.push(`Brak środków trwałych i WNiP w ewidencji w roku ${year}`)
  const regon = String(subject.regon ?? '').replace(/\D/g, '')
  const now = input.now ?? new Date()
  const xml =
    '<?xml version="1.0" encoding="UTF-8"?>\n' +
    `<JPK xmlns="${JPK_ST_KR_NS}" xmlns:etd="${JPK_KR_PD_ETD}">` +
    '<Naglowek>' +
    '<KodFormularza kodSystemowy="JPK_ST_KR (1)" wersjaSchemy="1-0">JPK_ST</KodFormularza>' +
    '<WariantFormularza>1</WariantFormularza>' +
    `<CelZlozenia>${input.purpose === 2 ? 2 : 1}</CelZlozenia>` +
    el('DataWytworzeniaJPK', now.toISOString().slice(0, 19) + 'Z') +
    el('RokDataOd', from) +
    el('RokDataDo', to) +
    '<DomyslnyKodWaluty>PLN</DomyslnyKodWaluty>' +
    el('KodUrzedu', s.tax_office_code) +
    '</Naglowek>' +
    '<Podmiot1>' +
    '<IdentyfikatorPodmiotu>' +
    el('etd:NIP', cleanNip(subject.nip)) +
    el('etd:PelnaNazwa', tok(subject.name, 240)) +
    (/^(\d{9}|\d{14})$/.test(regon) ? el('etd:REGON', regon) : '') +
    '</IdentyfikatorPodmiotu>' +
    `<Adres>${jpkAdresPol(s)}</Adres>` +
    '</Podmiot1>' +
    body +
    '</JPK>'
  return { xml, rows, warnings }
}

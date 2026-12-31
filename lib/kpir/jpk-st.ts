import { dualPlan, type AssetInput, type DepreciationMethod } from '@/lib/assets/depreciation'
import { assetsInYear, type JpkStAsset } from '@/lib/gl/jpk-st-kr'
import { round2 } from '@/lib/utils'
import { ETD_NS, el, header, subjectXml, type JpkSubjectInput } from './jpk'

/**
 * JPK_ST(1): ewidencja środków trwałych i WNiP do KPiR (część PKPIR, ZnacznikST = 2)
 * albo wykaz środków trwałych i WNiP do ewidencji przychodów – ryczałt (część EWP, ZnacznikST = 1).
 * Przekazywany razem z JPK_PKPIR / JPK_EWP (pierwszy raz w 2027 r. za 2026 r.).
 * Schemat: Schemat_JPK_ST(1)_v1-2.xsd, przestrzeń nazw http://jpk.mf.gov.pl/wzor/2024/11/26/11262/,
 * kodSystemowy „JPK_ST (1)”, wersjaSchemy 1-2. Wyposażenie nie trafia do pliku.
 */

export const JPK_ST_NS = 'http://jpk.mf.gov.pl/wzor/2024/11/26/11262/'

const METHOD: Record<DepreciationMethod, string> = { linear: 'L', degressive: 'D', one_time: 'J', none: 'X' }
/** Przyczyny wykreślenia w JPK_ST (bez „A” z JPK_ST_KR – przekwalifikowanie idzie jako „inne”). */
const DISPOSAL = new Set(['S', 'X', 'K', 'D', 'N', 'I'])
const ACQUISITION = new Set(['S', 'D', 'N', 'W', 'F', 'I'])
const KSEF_RE =
  /^([1-9]((\d[1-9])|([1-9]\d))\d{7}|M\d{9}|[A-Z]{3}\d{7})-(20[2-9][0-9]|2[1-9][0-9]{2}|[3-9][0-9]{3})(0[1-9]|1[0-2])(0[1-9]|[1-2][0-9]|3[0-1])-([0-9A-F]{6})-?([0-9A-F]{6})-([0-9A-F]{2})$/

const amt = (n: number) => round2(n).toFixed(2)
const pct = (n: number) => String(round2(Math.min(100, Math.max(0, n))))
const tok = (v: unknown, n = 256) =>
  String(v ?? '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, n)

export interface JpkStPitRow {
  id: string
  lp: number
  name: string
  inventory: string
  value: number
  /** odpisy podatkowe w roku (KPiR) */
  yearDepreciation: number
  /** odpisy podatkowe narastająco (KPiR) */
  totalDepreciation: number
  disposed: string | null
}

export interface JpkStPitResult {
  xml: string
  rows: JpkStPitRow[]
  warnings: string[]
}

export function buildJpkStPit(input: {
  subject: JpkSubjectInput
  /** true – wykaz do ewidencji przychodów (ryczałt), false – ewidencja do KPiR */
  ryczalt: boolean
  year: number
  purpose?: 1 | 2
  assets: JpkStAsset[]
  now?: Date
}): JpkStPitResult {
  const { year, ryczalt } = input
  const from = `${year}-01-01`
  const to = `${year}-12-31`
  const warnings: string[] = []
  const rows: JpkStPitRow[] = []
  const items = assetsInYear(input.assets, from, to).sort(
    (a, b) => a.commissioning_date.localeCompare(b.commissioning_date) || a.name.localeCompare(b.name),
  )
  const p = ryczalt ? 'F' : 'G'

  const body = items
    .map((a, i) => {
      const lp = i + 1
      const plan = dualPlan(a as AssetInput, `${year}-12`)
      const yearDep = round2(plan.filter(e => e.month >= `${year}-01`).reduce((t, e) => t + e.tax, 0))
      const totalDep = round2(plan.at(-1)?.taxAccumulated ?? (Number(a.opening_depreciation) || 0))
      const improvements = round2(
        (a.improvements ?? []).filter(x => x.change_date <= to).reduce((t, x) => t + (Number(x.amount) || 0), 0),
      )
      const inv = tok(a.inventory_number) || `${a.kind === 'wnip' ? 'WNiP' : 'ST'}/${lp}`
      const disposed = a.liquidation_date && a.liquidation_date <= to ? a.liquidation_date : null
      rows.push({
        id: a.id,
        lp,
        name: a.name,
        inventory: inv,
        value: round2(a.initial_value),
        yearDepreciation: ryczalt ? 0 : yearDep,
        totalDepreciation: ryczalt ? 0 : totalDep,
        disposed,
      })
      if (!tok(a.document_number) && !a.ksef_invoice_id)
        warnings.push(`„${a.name}”: brak numeru dokumentu przyjęcia (OT / faktury)`)
      const acq =
        a.acquisition_type && ACQUISITION.has(a.acquisition_type)
          ? a.acquisition_type
          : a.ksef_invoice_id || tok(a.document_number)
            ? 'F'
            : 'I'
      const acquired = a.acquisition_date || a.commissioning_date
      const rate = a.method === 'one_time' ? 100 : Number(a.rate) || 0
      if (!ryczalt && a.method !== 'none' && a.method !== 'one_time' && !rate)
        warnings.push(`„${a.name}”: brak stawki amortyzacji`)

      let disposal = ''
      if (disposed) {
        const type = a.disposal_type && DISPOSAL.has(a.disposal_type) ? a.disposal_type : 'I'
        if (!a.disposal_type) warnings.push(`„${a.name}”: wykreślony ${disposed} bez przyczyny, w pliku „inne”`)
        const doc = tok(a.disposal_document) || tok(a.liquidation_reason) || `LT/${inv}`
        const ksef = String(a.disposal_ksef ?? '').trim()
        if (ksef && !KSEF_RE.test(ksef)) warnings.push(`„${a.name}”: numer KSeF zbycia ma zły format, pominięty`)
        const n = ryczalt ? [12, 13, 14, 15] : [18, 19, 20, 21]
        disposal =
          el(`${p}_${n[0]}`, disposed) +
          el(`${p}_${n[1]}`, type) +
          el(`${p}_${n[2]}`, doc) +
          (ksef && KSEF_RE.test(ksef) ? `<KSeF>${el(`${p}_${n[3]}`, ksef)}</KSeF>` : '')
      }

      const head =
        el(`${p}_1`, lp) +
        el(a.kind === 'wnip' ? `${p}_3` : `${p}_2`, acquired) +
        el(`${p}_4`, a.commissioning_date) +
        el(`${p}_5`, tok(a.document_number) || `OT/${inv}`) +
        el(`${p}_6`, acq) +
        el(`${p}_7`, tok(a.name) || inv) +
        el(`${p}_8`, tok(a.kst))
      if (ryczalt)
        return (
          '<Wiersz>' +
          head +
          el('F_9', pct(rate)) +
          el('F_10', amt(a.initial_value)) +
          (improvements ? el('F_11', amt(a.initial_value + improvements)) : '') +
          disposal +
          el('F_16', '2') +
          '</Wiersz>'
        )
      return (
        '<Wiersz>' +
        head +
        el('G_9', METHOD[a.method] ?? 'I') +
        el('G_10', pct(rate)) +
        el('G_12', amt(a.initial_value)) +
        el('G_14', amt(yearDep)) +
        el('G_15', amt(totalDep)) +
        (improvements ? el('G_17', amt(improvements)) : '') +
        disposal +
        el('G_22', '2') +
        '</Wiersz>'
      )
    })
    .join('')

  const now = input.now ?? new Date()
  const part = ryczalt ? 'EWP' : 'PKPIR'
  const xml =
    '<?xml version="1.0" encoding="UTF-8"?>' +
    `<JPK xmlns="${JPK_ST_NS}" xmlns:etd="${ETD_NS}">` +
    header('JPK_ST', 'JPK_ST (1)', 1, year, input.subject, input.purpose === 2 ? 2 : 1, '1-2', now) +
    subjectXml(input.subject, `<ZnacznikST>${ryczalt ? 1 : 2}</ZnacznikST>`) +
    `<${part}>${body}</${part}>` +
    '</JPK>'
  return { xml, rows, warnings }
}

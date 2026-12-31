/**
 * Propozycje do ewidencji środków trwałych i wyposażenia z faktur zakupowych z KSeF.
 *
 * Progi (ustawa o PIT/CIT, rozporządzenie w sprawie KPiR):
 * - wyposażenie: wartość początkowa powyżej 1 500 zł – obowiązek ewidencji wyposażenia,
 * - środek trwały: wartość początkowa powyżej 10 000 zł – ewidencja ŚT i amortyzacja.
 * Wartością jest cena netto pozycji plus nieodliczony VAT. Pozycje usługowe (najem, abonament,
 * transport, naprawy…) i zakupy towarów/materiałów pomijamy, bo to nie jest majątek firmy.
 */
import { parseFaXml } from '@/lib/ksef/fa-xml'
import { round2 } from '@/lib/utils'

export const EQUIPMENT_THRESHOLD = 1500
export const FIXED_ASSET_THRESHOLD = 10000

export type AssetKind = 'st' | 'wnip' | 'wyp'

export interface CandidateInvoice {
  id: string
  invoice_number: string | null
  ksef_number: string | null
  issue_date: string
  booking_date: string | null
  seller_name: string | null
  net_amount: number | string | null
  vat_amount: number | string | null
  net_pln?: number | string | null
  vat_pln?: number | string | null
  vat_deduction: string | null
  kpir_category: string | null
  xml_content?: string | null
}

export interface AssetCandidate {
  invoice_id: string
  /** numer pozycji na fakturze; '' = cała faktura */
  line_no: string
  invoice_number: string | null
  issue_date: string
  booking_date: string | null
  seller_name: string | null
  name: string
  /** wartość początkowa: netto + nieodliczony VAT */
  value: number
  /** proponowany rodzaj: ŚT powyżej 10 000 zł, wyposażenie powyżej 1 500 zł */
  kind: 'st' | 'wyp'
}

/** Kategorie kosztów, w których szukamy wyposażenia (bez towarów, materiałów, płac, paliwa). */
const SEARCH_CATEGORIES = new Set(['other_expenses', 'no_vat_deduction', 'rnd', 'fixed_asset'])
const SERVICE_UNIT = /usł|godz|^h$|mies|m-c|mc$|dzień|doba|km$|rbh/i
const SERVICE_NAME =
  /najem|wynajem|dzierżaw|abonament|usług|transport|przew[oó]z|leasing|\brat[ay]\b|czynsz|serwis|napraw|monta[zż]|szkoleni|licencj[ae] na okres|subskrypc|opłat|prowizj|ubezpiecz|paliw|olej napędowy|benzyn/i

const toNum = (v: unknown) => {
  const n = Number(
    String(v ?? '')
      .replace(/\s/g, '')
      .replace(',', '.'),
  )
  return Number.isFinite(n) ? n : 0
}

/** Część VAT, której nie odliczono (wchodzi do wartości początkowej). */
function vatShare(deduction: string | null): number {
  if (deduction === '0') return 1
  if (deduction === '50') return 0.5
  return 0
}

/** Proponowany rodzaj wg wartości; null = poniżej progu wyposażenia. */
export function kindForValue(value: number): 'st' | 'wyp' | null {
  if (value > FIXED_ASSET_THRESHOLD) return 'st'
  if (value > EQUIPMENT_THRESHOLD) return 'wyp'
  return null
}

/**
 * Propozycje z faktur: pozycje (z XML faktury) o wartości jednostkowej powyżej 1 500 zł.
 * Faktura oznaczona jako „Środek trwały” bez XML trafia w całości.
 * `taken` – klucze `${invoice_id}:${line_no}` już przyjęte do ewidencji albo pominięte.
 */
export function assetCandidates(invoices: CandidateInvoice[], taken: Set<string>): AssetCandidate[] {
  const out: AssetCandidate[] = []
  for (const inv of invoices) {
    if (!SEARCH_CATEGORIES.has(inv.kpir_category ?? 'other_expenses')) continue
    // faktura w całości już w ewidencji (np. przyjęta przed wprowadzeniem pozycji)
    if (taken.has(`${inv.id}:`)) continue
    const net = toNum(inv.net_amount)
    const rate = net && inv.net_pln != null ? toNum(inv.net_pln) / net : 1
    const share = vatShare(inv.vat_deduction)
    const base = {
      invoice_id: inv.id,
      invoice_number: inv.invoice_number || inv.ksef_number,
      issue_date: inv.issue_date,
      booking_date: inv.booking_date,
      seller_name: inv.seller_name,
    }

    let lines: { no: string; name: string; unit?: string; qty: number; net: number; vatRate: number }[] = []
    if (inv.xml_content) {
      try {
        lines = parseFaXml(inv.xml_content)
          .lines.filter(l => !l.before)
          .map(l => {
            const qty = toNum(l.qty) || 1
            const lineNet = l.net != null ? toNum(l.net) : toNum(l.unitNet) * qty
            return { no: l.no, name: l.name, unit: l.unit, qty, net: lineNet, vatRate: toNum(l.rate) / 100 }
          })
      } catch {
        lines = []
      }
    }

    const before = out.length
    for (const l of lines) {
      if (taken.has(`${inv.id}:${l.no}`)) continue
      if (inv.kpir_category !== 'fixed_asset' && (SERVICE_UNIT.test(l.unit ?? '') || SERVICE_NAME.test(l.name)))
        continue
      // próg liczymy dla jednej sztuki (3 laptopy po 2 000 zł to 3 pozycje wyposażenia)
      const qty = Number.isInteger(l.qty) && l.qty > 0 ? l.qty : 1
      const unitValue = round2((l.net / qty) * (1 + l.vatRate * share) * rate)
      const kind = kindForValue(unitValue)
      if (!kind) continue
      out.push({
        ...base,
        line_no: l.no,
        name: qty > 1 ? `${l.name} (${qty} szt.)` : l.name,
        value: round2(unitValue * qty),
        kind,
      })
    }

    // Faktura oznaczona jako „Środek trwały” bez pozycji ponad próg (albo bez XML): proponujemy całą
    const anyLineTaken = lines.some(l => taken.has(`${inv.id}:${l.no}`))
    if (out.length === before && !anyLineTaken && inv.kpir_category === 'fixed_asset') {
      const value = round2((net + toNum(inv.vat_amount) * share) * rate)
      out.push({
        ...base,
        line_no: '',
        name: `Zakup od ${inv.seller_name ?? ''}`.trim(),
        value,
        kind: kindForValue(value) ?? 'st',
      })
    }
  }
  return out
}

import { XMLParser } from 'fast-xml-parser'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { getNbpRateBefore, type NbpRate } from '@/lib/invoicing/nbp'

/**
 * Kursy walut faktur pobranych z KSeF.
 *
 * Faktura w walucie obcej (np. EUR) liczy się w przychodach, VAT, KPiR i JPK po przeliczeniu na PLN.
 * Kurs: średni NBP (tabela A) z ostatniego dnia roboczego przed datą wystawienia faktury
 * (art. 31a ustawy o VAT, art. 11a ustawy o PIT). Gdy wystawca podał kurs w XML (KursWaluty),
 * bierzemy ten kurs, bo z nim faktura trafiła do KSeF.
 *
 * Baza liczy kwoty w PLN sama (kolumny net_pln / vat_pln / gross_pln, skrypt 100); tu uzupełniamy
 * tylko exchange_rate i vat_in_pln (KSeF podaje VAT faktury walutowej już w PLN, pola P_14_xW).
 */

const parser = new XMLParser({ ignoreAttributes: true, removeNSPrefix: true, parseTagValue: false, isArray: n => n === 'FaWiersz' })
const n = (v: unknown) => {
  const x = parseFloat(String(v ?? '').replace(',', '.'))
  return Number.isFinite(x) ? x : 0
}

interface XmlInfo {
  rate: number | null
  vatPln: number | null
}

function readXml(xml: string | null): XmlInfo {
  if (!xml) return { rate: null, vatPln: null }
  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const fa = (parser.parse(xml)?.Faktura?.Fa ?? null) as Record<string, any> | null
    if (!fa) return { rate: null, vatPln: null }
    const lineRate = n((fa.FaWiersz ?? [])[0]?.KursWaluty)
    const rate = n(fa.KursWalutyZ) || lineRate || null
    let vatPln: number | null = null
    for (const g of ['1', '2', '3', '4', '5']) {
      if (fa[`P_14_${g}W`] !== undefined) vatPln = (vatPln ?? 0) + n(fa[`P_14_${g}W`])
    }
    return { rate, vatPln }
  } catch {
    return { rate: null, vatPln: null }
  }
}

/** Czy vat_amount jest już w PLN (a netto i brutto w walucie faktury). */
function vatIsPln(row: { vat_amount: unknown; net_amount: unknown; gross_amount: unknown }, x: XmlInfo): boolean {
  const vat = n(row.vat_amount)
  if (!vat) return false
  if (x.vatPln != null) return Math.abs(vat - x.vatPln) < 0.05
  // Bez XML: VAT niezgodny z różnicą brutto − netto w walucie → podany w PLN
  return Math.abs(vat - (n(row.gross_amount) - n(row.net_amount))) > 0.05
}

const cache = new Map<string, Promise<NbpRate>>()
function nbp(currency: string, date: string) {
  const key = `${currency}|${date}`
  let p = cache.get(key)
  if (!p) {
    p = getNbpRateBefore(currency, date)
    p.catch(() => cache.delete(key))
    cache.set(key, p)
  }
  return p
}

/**
 * Uzupełnia kursy faktur walutowych z KSeF, które jeszcze ich nie mają (jednej firmy albo wszystkich).
 * Bezpieczne do wołania przy każdym wczytaniu zestawienia: gdy nic nie brakuje, to jedno małe zapytanie.
 */
export async function ensureKsefExchangeRates(companyId?: string | null, limit = 200): Promise<{ filled: number; failed: number }> {
  const supabase = createServiceRoleClient()
  let q = supabase
    .from('ksef_imported_invoices')
    .select('id, currency, issue_date, net_amount, vat_amount, gross_amount, xml_content')
    .neq('currency', 'PLN')
    .not('currency', 'is', null)
    .is('exchange_rate', null)
    .not('issue_date', 'is', null)
    .limit(limit)
  if (companyId) q = q.eq('company_id', companyId)
  const { data, error } = await q
  if (error || !data?.length) return { filled: 0, failed: 0 }
  let filled = 0
  let failed = 0
  await Promise.all(
    data.map(async r => {
      const x = readXml(r.xml_content as string | null)
      const date = String(r.issue_date).slice(0, 10)
      let upd: Record<string, unknown>
      try {
        if (x.rate && x.rate > 0) {
          upd = { exchange_rate: x.rate, exchange_rate_date: null, exchange_rate_table: null, exchange_rate_source: 'xml' }
        } else {
          const k = await nbp(String(r.currency), date)
          upd = { exchange_rate: k.rate, exchange_rate_date: k.date, exchange_rate_table: k.table, exchange_rate_source: 'nbp' }
        }
      } catch {
        failed++
        return
      }
      upd.vat_in_pln = vatIsPln(r, x)
      const { error: e } = await supabase.from('ksef_imported_invoices').update(upd).eq('id', r.id)
      if (e) failed++
      else filled++
    }),
  )
  return { filled, failed }
}

/** Jak wyżej, ale nigdy nie rzuca i nie czeka dłużej niż `ms` (zestawienia nie mogą przez to stanąć). */
export async function ensureKsefExchangeRatesQuietly(companyId?: string | null, ms = 4000): Promise<void> {
  await Promise.race([ensureKsefExchangeRates(companyId).catch(() => null), new Promise(res => setTimeout(res, ms))])
}

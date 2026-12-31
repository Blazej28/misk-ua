import { ensureKsefExchangeRatesQuietly } from '@/lib/ksef/exchange-rates'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { parseFaXml, type FaInvoice } from '@/lib/ksef/fa-xml'
import { activeRun, startXmlFetch } from '@/lib/ksef/xml-runs'
import { KSEF_NUMBER_PATTERN, XML_MAX_ATTEMPTS } from '@/lib/ksef/xml-backfill'
import { foodWarehouseCategory, isFoodBusiness } from '@/lib/warehouse/classify-food'
import { inSalePeriod, saleOrIssueFilter } from '@/lib/invoicing/sale-period'
import { ksefHasSaleDate } from '@/lib/invoicing/sale-date-column'
import { round2 } from '@/lib/utils'

/**
 * Zestawienie sprzedaży (faktury sprzedażowe z KSeF): według kontrahentów, rodzaju sprzedaży i stawek VAT.
 * Rodzaj sprzedaży liczony z pozycji faktur (XML), kwoty pozycji dopasowane do sum z nagłówka faktury.
 */

const KSEF_RE = new RegExp(KSEF_NUMBER_PATTERN)

export const NO_DETAILS = 'Bez szczegółów (treść faktury nie jest jeszcze pobrana)'

export interface Money {
  net: number
  vat: number
  gross: number
}
export interface SalesBuyerRow extends Money {
  key: string
  name: string
  nip: string | null
  count: number
  share: number
  kinds: Record<string, number>
}
export interface SalesKindRow extends Money {
  name: string
  count: number
  share: number
}
export interface SalesRateRow extends Money {
  rate: string
}
export interface SalesProductRow {
  name: string
  kind: string
  unit: string | null
  qty: number
  net: number
  count: number
}
export interface SalesReport {
  totals: Money & { count: number; buyers: number; corrections: number }
  buyers: SalesBuyerRow[]
  kinds: SalesKindRow[]
  rates: SalesRateRow[]
  products: SalesProductRow[]
  details: { withXml: number; missing: number; running: boolean }
  food: boolean
}

const num = (v?: string | number | null) => {
  const n = Number(String(v ?? '').replace(',', '.'))
  return Number.isFinite(n) ? n : 0
}
const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ł/g, 'l')

const SERVICE = /transport|dowoz|dostaw[ay]|uslug|wynaj|catering|obslug|montaz|naprawa|serwis|abonament|prowizj/
const CONFECTIONERY =
  /ciast|tort|pacz|drozdz|babk|babecz|serni|makowc|makowi|rogal|rogalik|ekler|kremow|ptys|muffin|rurk|bez[ay]\b|keks|piernik|szarlot|tartal|tarta|deser|strucl|faworki|chrust|pralin|napoleon|karpatk|wuzet|kolacz|kruch|francusk|croissant|donut|cukiern|monte|kostka|ciastk|ciasteczk|torci|bankiet|bakiet|bajader|hosti|oplat|wachlarz|chmurk|mufin|mazur|bezik|bezy|w-?zet|pasztecik|szachownic|poncz|sernik/
const BREAD = /chleb|bulk|bulecz|bagiet|chalk|pieczyw|kajzer|grahamk|bajgl|bajgiel|precel|razow/

/** Rodzaj sprzedaży pozycji faktury. */
export function salesKind(name: string, unit: string | null | undefined, food: boolean): string {
  const n = norm(name)
  const u = norm(unit ?? '')
  if (SERVICE.test(n) || /^usl/.test(u)) return 'Usługi i transport'
  if (!food) return 'Towary i materiały'
  if (CONFECTIONERY.test(n)) return 'Wyroby cukiernicze (własna produkcja)'
  if (BREAD.test(n)) return 'Pieczywo'
  const cat = foodWarehouseCategory(name)
  if (cat === 'Pieczywo i wyroby cukiernicze') return 'Wyroby cukiernicze (własna produkcja)'
  if (cat === 'Usługi (nie towar)') return 'Usługi i transport'
  return 'Towary handlowe (sklep)'
}

interface InvRow {
  id: string
  ksef_number: string | null
  invoice_type: string | null
  buyer_name: string | null
  buyer_nip: string | null
  buyer_identifier_value: string | null
  net_amount: number | null
  vat_amount: number | null
  gross_amount: number | null
  net_pln: number | null
  vat_pln: number | null
  gross_pln: number | null
  exchange_rate: number | null
  currency: string | null
  xml_content: string | null
  xml_attempts: number | null
}

/** Brakuje treści faktur: uruchom w tle pobieranie paczkowe z KSeF (cron sam pomija, gdy przebieg już trwa). */
const startBackgroundFetch = () => startXmlFetch('sprzedaz')

export async function salesReport(
  companyId: string,
  from: string,
  to: string,
  startFetch = false,
): Promise<SalesReport> {
  await ensureKsefExchangeRatesQuietly(companyId)
  const supabase = createServiceRoleClient()
  const { data: comp } = await supabase
    .from('companies')
    .select('pkd_main, pkd_codes')
    .eq('id', companyId)
    .maybeSingle()
  const food = isFoodBusiness(comp ?? null)

  const rows: InvRow[] = []
  const ksefSale = await ksefHasSaleDate(supabase)
  for (let off = 0; ; off += 1000) {
    const { data, error } = await supabase
      .from('ksef_imported_invoices')
      .select(
        (ksefSale
          ? 'id, ksef_number, issue_date, sale_date, invoice_type, buyer_name, buyer_nip, buyer_identifier_value, net_amount, vat_amount, gross_amount, net_pln, vat_pln, gross_pln, exchange_rate, currency, xml_content, xml_attempts, review_status'
          : 'id, ksef_number, issue_date, invoice_type, buyer_name, buyer_nip, buyer_identifier_value, net_amount, vat_amount, gross_amount, net_pln, vat_pln, gross_pln, exchange_rate, currency, xml_content, xml_attempts, review_status') as 'id, ksef_number, issue_date, sale_date, invoice_type, buyer_name, buyer_nip, buyer_identifier_value, net_amount, vat_amount, gross_amount, net_pln, vat_pln, gross_pln, exchange_rate, currency, xml_content, xml_attempts, review_status',
      )
      .eq('company_id', companyId)
      .eq('subject_type', 'Subject1')
      // Zestawienie sprzedaży wg daty sprzedaży (P_6), a gdy jej brak – wg daty wystawienia
      .or(saleOrIssueFilter(from, to, ksefSale))
      .order('issue_date')
      .order('id')
      .range(off, off + 999)
    if (error) throw new Error(error.message)
    for (const r of data ?? [])
      if (r.review_status !== 'hidden' && r.review_status !== 'rejected' && inSalePeriod(r, from, to))
        rows.push(r as unknown as InvRow)
    if ((data ?? []).length < 1000) break
  }

  const totals = { net: 0, vat: 0, gross: 0, count: rows.length, buyers: 0, corrections: 0 }
  const buyers = new Map<string, SalesBuyerRow>()
  const kinds = new Map<string, SalesKindRow>()
  const rates = new Map<string, SalesRateRow>()
  const products = new Map<string, SalesProductRow>()
  let withXml = 0

  const addKind = (name: string, m: Money, invoiceSeen: Set<string>) => {
    const k = kinds.get(name) ?? { name, net: 0, vat: 0, gross: 0, count: 0, share: 0 }
    k.net += m.net
    k.vat += m.vat
    k.gross += m.gross
    if (!invoiceSeen.has(name)) {
      k.count++
      invoiceSeen.add(name)
    }
    kinds.set(name, k)
  }

  for (const inv of rows) {
    // Kwoty w PLN (faktury walutowe po kursie NBP z dnia roboczego przed wystawieniem)
    const m: Money = {
      net: num(inv.net_pln ?? inv.net_amount),
      vat: num(inv.vat_pln ?? inv.vat_amount),
      gross: num(inv.gross_pln ?? inv.gross_amount),
    }
    totals.net += m.net
    totals.vat += m.vat
    totals.gross += m.gross
    if (/^kor/i.test(inv.invoice_type ?? '')) totals.corrections++

    const nip = (inv.buyer_nip || inv.buyer_identifier_value || '').replace(/\D/g, '') || null
    const bname = (inv.buyer_name || '').trim() || (nip ? `NIP ${nip}` : 'Odbiorca bez danych')
    const key = nip ?? norm(bname)
    const b = buyers.get(key) ?? { key, name: bname, nip, count: 0, net: 0, vat: 0, gross: 0, share: 0, kinds: {} }
    b.count++
    b.net += m.net
    b.vat += m.vat
    b.gross += m.gross
    buyers.set(key, b)

    const seen = new Set<string>()
    let fa: FaInvoice | null = null
    if (inv.xml_content) {
      try {
        fa = parseFaXml(inv.xml_content)
      } catch {
        fa = null
      }
    }
    if (fa) withXml++
    // stawki VAT z podsumowania faktury
    // (faktura walutowa: kwoty z XML są w walucie, przeliczamy kursem faktury)
    const fx = (inv.currency ?? 'UAH') !== 'UAH' && num(inv.net_amount) ? m.net / num(inv.net_amount) : 1
    for (const vr of fa?.vatRows ?? []) {
      const rr = rates.get(vr.rate) ?? { rate: vr.rate, net: 0, vat: 0, gross: 0 }
      rr.net += vr.net * fx
      rr.vat += vr.vat * fx
      rr.gross += (vr.net + vr.vat) * fx
      rates.set(vr.rate, rr)
    }
    // pozycje: korekta = stan po minus stan przed
    const lines = (fa?.lines ?? [])
      .map(l => {
        const qty = num(l.qty)
        const net =
          l.net != null && l.net !== ''
            ? num(l.net)
            : l.gross
              ? num(l.gross) / (1 + num(l.rate) / 100)
              : qty * num(l.unitNet)
        return { l, qty: l.before ? -qty : qty, net: l.before ? -net : net }
      })
      .filter(x => x.l.name)
    const linesNet = lines.reduce((s, x) => s + x.net, 0)
    if (!fa || !lines.length || Math.abs(linesNet) < 0.005) {
      addKind(NO_DETAILS, m, seen)
      b.kinds[NO_DETAILS] = (b.kinds[NO_DETAILS] ?? 0) + m.net
      continue
    }
    for (const x of lines) {
      const share = x.net / linesNet
      const kind = salesKind(x.l.name, x.l.unit, food)
      const part = { net: m.net * share, vat: m.vat * share, gross: m.gross * share }
      addKind(kind, part, seen)
      b.kinds[kind] = (b.kinds[kind] ?? 0) + part.net
      const pk = `${norm(x.l.name).replace(/\s+/g, ' ').trim()}|${x.l.unit ?? ''}`
      const p = products.get(pk) ?? { name: x.l.name.trim(), kind, unit: x.l.unit ?? null, qty: 0, net: 0, count: 0 }
      p.qty += x.qty
      p.net += part.net
      p.count++
      products.set(pk, p)
    }
  }

  const pct = (v: number) => (totals.net ? Math.round((v / totals.net) * 1000) / 10 : 0)
  const round = <T extends Money>(o: T): T => ({ ...o, net: round2(o.net), vat: round2(o.vat), gross: round2(o.gross) })
  const buyerRows = [...buyers.values()]
    .map(b => ({
      ...round(b),
      share: pct(b.net),
      kinds: Object.fromEntries(Object.entries(b.kinds).map(([k, v]) => [k, round2(v)])),
    }))
    .sort((a, b) => b.net - a.net)
  totals.buyers = buyerRows.length
  return {
    totals: { ...totals, net: round2(totals.net), vat: round2(totals.vat), gross: round2(totals.gross) },
    buyers: buyerRows,
    kinds: [...kinds.values()]
      .map(k => ({ ...round(k), share: pct(k.net) }))
      .sort((a, b) => (a.name === NO_DETAILS ? 1 : b.name === NO_DETAILS ? -1 : b.net - a.net)),
    rates: [...rates.values()].map(round).sort((a, b) => b.net - a.net),
    products: [...products.values()]
      .map(p => ({ ...p, qty: Math.round(p.qty * 1000) / 1000, net: round2(p.net) }))
      .sort((a, b) => b.net - a.net)
      .slice(0, 200),
    details: {
      withXml,
      missing: rows.length - withXml,
      // pobieranie trwa (albo właśnie je uruchomiliśmy), gdy brakuje treści faktur z prawdziwym numerem KSeF
      running: rows.some(
        r =>
          !r.xml_content &&
          r.ksef_number &&
          KSEF_RE.test(r.ksef_number) &&
          Number(r.xml_attempts ?? 0) < XML_MAX_ATTEMPTS,
      )
        ? startFetch
          ? await startBackgroundFetch()
          : !!(await activeRun().catch(() => null))
        : false,
    },
    food,
  }
}

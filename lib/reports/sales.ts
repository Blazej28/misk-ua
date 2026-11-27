import { createServiceRoleClient } from '@/lib/supabase/server'
import { parseFaXml, type FaInvoice } from '@/lib/ksef/fa-xml'
import { clientFor } from '@/lib/invoicing/purchase-due'
import { KSEF_NUMBER_PATTERN, XML_MAX_ATTEMPTS } from '@/lib/ksef/xml-backfill'
import { foodWarehouseCategory, isFoodBusiness } from '@/lib/warehouse/classify-food'

/**
 * Zestawienie sprzedaży (faktury sprzedażowe z KSeF): według kontrahentów, rodzaju sprzedaży i stawek VAT.
 * Rodzaj sprzedaży liczony z pozycji faktur (XML), kwoty pozycji dopasowane do sum z nagłówka faktury.
 */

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
  details: { withXml: number; missing: number; downloaded: number; limited: boolean }
  food: boolean
}

const r2 = (n: number) => Math.round(n * 100) / 100
const num = (v?: string | number | null) => {
  const n = Number(String(v ?? '').replace(',', '.'))
  return Number.isFinite(n) ? n : 0
}
const norm = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/ł/g, 'l')

const SERVICE = /transport|dowoz|dostaw[ay]|uslug|wynaj|catering|obslug|montaz|naprawa|serwis|abonament|prowizj/
const CONFECTIONERY =
  /ciast|tort|pacz|drozdz|babk|babecz|serni|makowc|makowi|rogal|rogalik|ekler|kremow|ptys|muffin|rurk|bez[ay]\b|keks|piernik|szarlot|tartal|tarta|deser|strucl|faworki|chrust|pralin|napoleon|karpatk|wuzet|kolacz|kruch|francusk|croissant|donut|cukiernic|monte|kostka|ciastk|ciasteczk/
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
  xml_content: string | null
  xml_attempts: number | null
}

/** Dociąga z KSeF brakującą treść faktur sprzedaży tej firmy (w limicie czasu). */
async function fillMissingXml(companyId: string, rows: InvRow[], deadline: number) {
  const re = new RegExp(KSEF_NUMBER_PATTERN)
  const todo = rows.filter(r => !r.xml_content && r.ksef_number && re.test(r.ksef_number) && Number(r.xml_attempts ?? 0) < XML_MAX_ATTEMPTS)
  let downloaded = 0
  let limited = false
  if (!todo.length) return { downloaded, limited }
  const c = await clientFor(companyId).catch(() => null)
  if (!c) return { downloaded, limited }
  const supabase = createServiceRoleClient()
  for (const r of todo) {
    if (Date.now() > deadline) break
    try {
      const xml = await c.client.downloadInvoiceXml(c.nip, r.ksef_number!)
      const now = new Date().toISOString()
      await supabase.from('ksef_imported_invoices').update({ xml_content: xml, xml_downloaded_at: now, xml_error: null, xml_error_at: null }).eq('id', r.id).is('xml_content', null)
      r.xml_content = xml
      downloaded++
    } catch (e) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const status = (e as any)?.response?.status
      if (status === 429) {
        limited = true
        break
      }
      await supabase
        .from('ksef_imported_invoices')
        .update({ xml_error: String((e as Error).message ?? 'Błąd').slice(0, 500), xml_error_at: new Date().toISOString(), xml_attempts: Number(r.xml_attempts ?? 0) + 1 })
        .eq('id', r.id)
    }
  }
  return { downloaded, limited }
}

export async function salesReport(companyId: string, from: string, to: string, fetchBudgetMs = 0): Promise<SalesReport> {
  const supabase = createServiceRoleClient()
  const { data: comp } = await supabase.from('companies').select('pkd_main').eq('id', companyId).maybeSingle()
  const food = isFoodBusiness((comp?.pkd_main as string | null) ?? null)

  const rows: InvRow[] = []
  for (let off = 0; ; off += 1000) {
    const { data, error } = await supabase
      .from('ksef_imported_invoices')
      .select('id, ksef_number, invoice_type, buyer_name, buyer_nip, buyer_identifier_value, net_amount, vat_amount, gross_amount, xml_content, xml_attempts, review_status')
      .eq('company_id', companyId)
      .eq('subject_type', 'Subject1')
      .gte('issue_date', from)
      .lte('issue_date', to)
      .order('issue_date')
      .order('id')
      .range(off, off + 999)
    if (error) throw new Error(error.message)
    for (const r of data ?? []) if (r.review_status !== 'hidden' && r.review_status !== 'rejected') rows.push(r as unknown as InvRow)
    if ((data ?? []).length < 1000) break
  }

  const fill = fetchBudgetMs > 0 ? await fillMissingXml(companyId, rows, Date.now() + fetchBudgetMs) : { downloaded: 0, limited: false }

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
    const m: Money = { net: num(inv.net_amount), vat: num(inv.vat_amount), gross: num(inv.gross_amount) }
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
    for (const vr of fa?.vatRows ?? []) {
      const rr = rates.get(vr.rate) ?? { rate: vr.rate, net: 0, vat: 0, gross: 0 }
      rr.net += vr.net
      rr.vat += vr.vat
      rr.gross += vr.net + vr.vat
      rates.set(vr.rate, rr)
    }
    // pozycje: korekta = stan po minus stan przed
    const lines = (fa?.lines ?? [])
      .map(l => {
        const qty = num(l.qty)
        const net = l.net != null && l.net !== '' ? num(l.net) : l.gross ? num(l.gross) / (1 + num(l.rate) / 100) : qty * num(l.unitNet)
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
  const round = <T extends Money>(o: T): T => ({ ...o, net: r2(o.net), vat: r2(o.vat), gross: r2(o.gross) })
  const buyerRows = [...buyers.values()]
    .map(b => ({ ...round(b), share: pct(b.net), kinds: Object.fromEntries(Object.entries(b.kinds).map(([k, v]) => [k, r2(v)])) }))
    .sort((a, b) => b.net - a.net)
  totals.buyers = buyerRows.length
  return {
    totals: { ...totals, net: r2(totals.net), vat: r2(totals.vat), gross: r2(totals.gross) },
    buyers: buyerRows,
    kinds: [...kinds.values()].map(k => ({ ...round(k), share: pct(k.net) })).sort((a, b) => (a.name === NO_DETAILS ? 1 : b.name === NO_DETAILS ? -1 : b.net - a.net)),
    rates: [...rates.values()].map(round).sort((a, b) => b.net - a.net),
    products: [...products.values()]
      .map(p => ({ ...p, qty: Math.round(p.qty * 1000) / 1000, net: r2(p.net) }))
      .sort((a, b) => b.net - a.net)
      .slice(0, 200),
    details: { withXml, missing: rows.length - withXml, downloaded: fill.downloaded, limited: fill.limited },
    food,
  }
}

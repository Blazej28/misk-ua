/**
 * Faktury sprzedaży zdejmują towar z magazynu, a koszt sprzedanego towaru liczy się metodą FIFO.
 *
 * Każda pozycja towarowa wystawionej faktury sprzedaży (MiSK albo pobrana z KSeF) to wydanie z magazynu.
 * Pozycję magazynu rozpoznajemy po: sygnaturze produktu z Allegro (alias „sku:…”), nazwie z faktury
 * (ta sama nazwa co przy dostawie albo nazwa „dołączona” wcześniej), inaczej pozycja czeka na wskazanie
 * („Który to towar w magazynie?”) – wybór zapamiętuje się i kolejne sprzedaże idą już same.
 */

import { createServiceRoleClient } from '@/lib/supabase/server'
import { parseFaXml } from '@/lib/ksef/fa-xml'
import { purchaseKey } from '@/lib/invoicing/purchase-materials'
import { issuedPartNames } from '@/lib/service-orders/server'
import { isWarehouseLine } from './classify'
import { fifoAll, type FifoMove } from './fifo'
import { round2 } from '@/lib/utils'
import { allRows } from '@/lib/supabase/fetch-all'

export const SALES_FIFO_HINT = 'Скрипт scripts/250-prodazh-cherez-internet-fifo.sql запускається сам після злиття змін'

const num = (v: unknown) => {
  const n = typeof v === 'number' ? v : Number.parseFloat(String(v ?? '').replace(',', '.'))
  return Number.isFinite(n) ? n : 0
}
const r4 = (n: number) => Math.round(n * 10_000) / 10_000

export interface SaleLine {
  lineNo: number
  name: string
  unit: string | null
  qty: number
  sku: string | null
  key: string
}

interface SaleDoc {
  ref: string
  number: string | null
  date: string
  buyer: string | null
  orderId: string | null
  lines: SaleLine[]
  /** Nazwy części wydanych z magazynu już na zleceniu serwisowym */
  issued?: Set<string>
}

const DELIVERY =
  /^(dostawa|wysylka|przesylka|koszt(y)? (dostawy|wysylki)|доставка|відправлення|пересилання|нова пошта|укрпошта|meest)/
/**
 * Ключ назви для складу (UA): малі літери, латиниця, кирилиця й цифри. purchaseKey з purchase-materials прибирає
 * кирилицю, тому українські назви товарів давали б порожній ключ і всі «збігалися» б між собою.
 */
export function saleKey(name: string): string {
  return name
    .toLowerCase()
    .replace(/ё/g, 'е')
    .normalize('NFC')
    .replace(/[^a-z0-9а-яіїєґ]+/g, ' ')
    .trim()
    .replace(/\s+/g, ' ')
    .slice(0, 300)
}

/** Pozycja do zdjęcia ze stanu: towar (nie usługa, nie dostawa) z dodatnią ilością. */
export function stockLine(name: string, unit: string | null, qty: number): boolean {
  return qty > 0 && isWarehouseLine(name, unit) && !DELIVERY.test(purchaseKey(name))
}

async function itemIndex(companyId: string) {
  const supabase = createServiceRoleClient()
  const [{ data: items }, { data: aliases }] = await Promise.all([
    allRows(supabase.from('warehouse_items').select('id, item_key').eq('company_id', companyId)),
    allRows(supabase.from('warehouse_item_aliases').select('item_key, item_id').eq('company_id', companyId)),
  ])
  const byKey = new Map<string, string>()
  for (const i of items ?? []) byKey.set(i.item_key as string, i.id as string)
  for (const a of aliases ?? []) byKey.set(a.item_key as string, a.item_id as string)
  return byKey
}

const findItem = (byKey: Map<string, string>, l: SaleLine) =>
  (l.sku && byKey.get(`sku:${l.sku.toLowerCase()}`)) || byKey.get(l.key) || null

/** Wystawione faktury sprzedaży, których magazyn jeszcze nie przejrzał (od najstarszych). */
async function pendingDocs(companyId: string, since: string, limit: number): Promise<SaleDoc[]> {
  const supabase = createServiceRoleClient()
  const { data: done } = await allRows(
    supabase.from('warehouse_sale_scans').select('sale_ref').eq('company_id', companyId),
    { key: ['company_id', 'sale_ref'] },
  )
  const doneRefs = new Set((done ?? []).map(d => d.sale_ref as string))
  const docs: SaleDoc[] = []
  const { data: app } = await allRows(
    supabase
      .from('sales_invoices')
      .select('id, number, issue_date, sale_date, buyer_name')
      .eq('company_id', companyId)
      .eq('status', 'issued')
      .in('kind', ['VAT', 'UPR', 'ROZ'])
      .gte('issue_date', since)
      .order('issue_date'),
  )
  const appNumbers = new Set((app ?? []).map(a => a.number as string))
  const todoApp = (app ?? []).filter(a => !doneRefs.has(`app:${a.id}`)).slice(0, limit)
  if (todoApp.length) {
    const ids = todoApp.map(a => a.id as string)
    const items: Record<string, { position: number; name: string; unit: string | null; quantity: number }[]> = {}
    for (let i = 0; i < ids.length; i += 200) {
      const { data } = await allRows(
        supabase
          .from('sales_invoice_items')
          .select('invoice_id, position, name, unit, quantity, is_before')
          .in('invoice_id', ids.slice(i, i + 200)),
      )
      for (const it of data ?? []) {
        if (it.is_before) continue
        ;(items[it.invoice_id as string] ??= []).push({
          position: it.position as number,
          name: it.name as string,
          unit: (it.unit as string | null) ?? null,
          quantity: num(it.quantity),
        })
      }
    }
    // sygnatury produktów z zamówień (Allegro offer.external.id) – po kolejności pozycji
    const skus = new Map<string, { orderId: string; skus: (string | null)[] }>()
    for (let i = 0; i < ids.length; i += 200) {
      const { data } = await supabase
        .from('shop_orders')
        .select('id, invoice_id, lines')
        .eq('company_id', companyId)
        .in('invoice_id', ids.slice(i, i + 200))
      for (const o of data ?? [])
        skus.set(o.invoice_id as string, {
          orderId: o.id as string,
          skus: ((o.lines as { sku?: string | null }[]) ?? []).map(l => l.sku ?? null),
        })
    }
    const issued = await issuedPartNames(companyId, ids)
    for (const a of todoApp) {
      const lines = (items[a.id as string] ?? []).sort((x, y) => x.position - y.position)
      const s = skus.get(a.id as string)
      docs.push({
        ref: `app:${a.id}`,
        number: (a.number as string | null) ?? null,
        date: ((a.sale_date as string | null) ?? (a.issue_date as string)) as string,
        buyer: (a.buyer_name as string | null) ?? null,
        orderId: s?.orderId ?? null,
        issued: issued.get(a.id as string),
        lines: lines.map((l, i) => ({
          lineNo: l.position || i + 1,
          name: l.name,
          unit: l.unit,
          qty: l.quantity,
          sku: s?.skus[i] ?? null,
          key: purchaseKey(l.name),
        })),
      })
    }
  }
  if (docs.length < limit) {
    const { data: ksef } = await allRows(
      supabase
        .from('ksef_imported_invoices')
        .select('id, invoice_number, issue_date, buyer_name')
        .eq('company_id', companyId)
        .eq('subject_type', 'Subject1')
        .not('xml_content', 'is', null)
        .gte('issue_date', since)
        .order('issue_date'),
    )
    const todo = (ksef ?? [])
      .filter(k => !doneRefs.has(`ksef:${k.id}`) && !appNumbers.has(k.invoice_number as string))
      .slice(0, limit - docs.length)
    for (let i = 0; i < todo.length; i += 25) {
      const { data } = await supabase
        .from('ksef_imported_invoices')
        .select('id, xml_content')
        .in(
          'id',
          todo.slice(i, i + 25).map(t => t.id),
        )
      for (const row of data ?? []) {
        const meta = todo.find(t => t.id === row.id)!
        let lines: SaleLine[] = []
        try {
          const fa = parseFaXml(String(row.xml_content))
          if (/^KOR/.test(fa.kind ?? '')) lines = []
          else
            lines = fa.lines
              .filter(l => !l.before && l.name)
              .map((l, j) => ({
                lineNo: Number.parseInt(l.no, 10) || j + 1,
                name: l.name,
                unit: l.unit ?? null,
                qty: num(l.qty),
                sku: null,
                key: purchaseKey(l.name),
              }))
        } catch {
          lines = []
        }
        docs.push({
          ref: `ksef:${row.id}`,
          number: (meta.invoice_number as string | null) ?? null,
          date: meta.issue_date as string,
          buyer: (meta.buyer_name as string | null) ?? null,
          orderId: null,
          lines,
        })
      }
    }
  }
  return docs
}

export interface ScanResult {
  scanned: number
  moves: number
  unmatched: number
  remaining: boolean
}

/** Przegląda kolejne faktury sprzedaży i zapisuje wydania z magazynu. */
export async function scanSales(companyId: string, since: string, limit = 300): Promise<ScanResult> {
  const supabase = createServiceRoleClient()
  const docs = await pendingDocs(companyId, since, limit)
  const byKey = await itemIndex(companyId)
  let moves = 0
  let unmatched = 0
  for (const d of docs) {
    const rows: Record<string, unknown>[] = []
    const missing: {
      lineNo: number
      name: string
      qty: number
      unit: string | null
      sku: string | null
      key: string
    }[] = []
    let count = 0
    for (const l of d.lines) {
      if (!stockLine(l.name, l.unit, l.qty) || d.issued?.has(l.name)) continue
      count++
      const itemId = findItem(byKey, l)
      if (!itemId) {
        missing.push({
          lineNo: l.lineNo,
          name: l.name.slice(0, 300),
          qty: r4(l.qty),
          unit: l.unit,
          sku: l.sku,
          key: l.key,
        })
        continue
      }
      rows.push(saleMove(companyId, itemId, d, l))
    }
    if (rows.length) {
      const { error } = await supabase
        .from('warehouse_moves')
        .upsert(rows, { onConflict: 'company_id,sale_ref,line_no', ignoreDuplicates: true })
      if (error) throw new Error(error.message)
      moves += rows.length
    }
    unmatched += missing.length
    const { error } = await supabase.from('warehouse_sale_scans').upsert(
      {
        company_id: companyId,
        sale_ref: d.ref,
        invoice_number: d.number,
        issue_date: d.date,
        lines: count,
        unmatched: missing,
        scanned_at: new Date().toISOString(),
      },
      { onConflict: 'company_id,sale_ref' },
    )
    if (error) throw new Error(error.message)
  }
  return { scanned: docs.length, moves, unmatched, remaining: docs.length >= limit }
}

function saleMove(
  companyId: string,
  itemId: string,
  d: Pick<SaleDoc, 'ref' | 'date' | 'number' | 'buyer' | 'orderId'>,
  l: Pick<SaleLine, 'lineNo' | 'qty' | 'name'>,
) {
  return {
    company_id: companyId,
    item_id: itemId,
    kind: 'out',
    qty: r4(l.qty),
    move_date: d.date,
    sale_ref: d.ref,
    line_no: l.lineNo,
    invoice_number: d.number,
    target: d.buyer?.slice(0, 200) ?? null,
    note: l.name.slice(0, 500),
    shop_order_id: d.orderId,
  }
}

export interface UnmatchedLine {
  saleRef: string
  invoiceNumber: string | null
  date: string | null
  lineNo: number
  name: string
  qty: number
  sku: string | null
  key: string
}

export async function listUnmatched(companyId: string): Promise<UnmatchedLine[]> {
  const { data, error } = await allRows(
    createServiceRoleClient()
      .from('warehouse_sale_scans')
      .select('sale_ref, invoice_number, issue_date, unmatched')
      .eq('company_id', companyId)
      .neq('unmatched', '[]')
      .order('issue_date', { ascending: false }),
    { key: ['company_id', 'sale_ref'] },
  )
  if (error) throw error
  const out: UnmatchedLine[] = []
  for (const s of data ?? []) {
    for (const u of (s.unmatched as { lineNo: number; name: string; qty: number; sku: string | null; key: string }[]) ??
      []) {
      out.push({
        saleRef: s.sale_ref as string,
        invoiceNumber: (s.invoice_number as string | null) ?? null,
        date: (s.issue_date as string | null) ?? null,
        lineNo: u.lineNo,
        name: u.name,
        qty: u.qty,
        sku: u.sku ?? null,
        key: u.key,
      })
    }
  }
  return out
}

/**
 * „Który to towar w magazynie?” – zapamiętuje nazwę (i sygnaturę) jako drugą nazwę pozycji magazynu
 * i zdejmuje ze stanu wszystkie czekające sprzedaże z tą nazwą. Zwraca liczbę zapisanych wydań.
 */
export async function pairSaleName(
  companyId: string,
  userId: string,
  key: string,
  sku: string | null,
  itemId: string,
  name: string,
): Promise<number> {
  const supabase = createServiceRoleClient()
  const { data: it } = await supabase
    .from('warehouse_items')
    .select('id')
    .eq('id', itemId)
    .eq('company_id', companyId)
    .maybeSingle()
  if (!it) throw new Error('Позицію складу не знайдено')
  const aliases = [
    { company_id: companyId, item_key: key, item_id: itemId, name: name.slice(0, 300), created_by: userId },
  ]
  if (sku)
    aliases.push({
      company_id: companyId,
      item_key: `sku:${sku.toLowerCase()}`,
      item_id: itemId,
      name: name.slice(0, 300),
      created_by: userId,
    })
  const { error } = await supabase.from('warehouse_item_aliases').upsert(aliases, { onConflict: 'company_id,item_key' })
  if (error) throw new Error(error.message)
  const { data: scans } = await allRows(
    supabase
      .from('warehouse_sale_scans')
      .select('sale_ref, invoice_number, issue_date, unmatched')
      .eq('company_id', companyId)
      .neq('unmatched', '[]'),
    { key: ['company_id', 'sale_ref'] },
  )
  let n = 0
  for (const s of scans ?? []) {
    const list = (s.unmatched as { lineNo: number; key: string; sku: string | null; name: string; qty: number }[]) ?? []
    const hit = list.filter(u => u.key === key || (sku && u.sku && u.sku.toLowerCase() === sku.toLowerCase()))
    if (!hit.length) continue
    const { data: order } = await supabase
      .from('shop_orders')
      .select('id')
      .eq('company_id', companyId)
      .eq('invoice_id', (s.sale_ref as string).split(':')[1])
      .maybeSingle()
    const doc = {
      ref: s.sale_ref as string,
      date: s.issue_date as string,
      number: (s.invoice_number as string | null) ?? null,
      buyer: null,
      orderId: (order?.id as string | undefined) ?? null,
    }
    const rows = hit.map(u => saleMove(companyId, itemId, doc, u))
    const { error: me } = await supabase
      .from('warehouse_moves')
      .upsert(rows, { onConflict: 'company_id,sale_ref,line_no', ignoreDuplicates: true })
    if (me) throw new Error(me.message)
    n += rows.length
    await supabase
      .from('warehouse_sale_scans')
      .update({ unmatched: list.filter(u => !hit.includes(u)) })
      .eq('company_id', companyId)
      .eq('sale_ref', s.sale_ref)
  }
  return n
}

/** „To nie jest towar z magazynu” – pozycja przestaje czekać (np. usługa, gratis). */
export async function skipSaleLine(companyId: string, saleRef: string, lineNo: number) {
  const supabase = createServiceRoleClient()
  const { data: s } = await supabase
    .from('warehouse_sale_scans')
    .select('unmatched')
    .eq('company_id', companyId)
    .eq('sale_ref', saleRef)
    .maybeSingle()
  if (!s) return
  const list = ((s.unmatched as { lineNo: number }[]) ?? []).filter(u => u.lineNo !== lineNo)
  await supabase
    .from('warehouse_sale_scans')
    .update({ unmatched: list })
    .eq('company_id', companyId)
    .eq('sale_ref', saleRef)
}

// Koszt sprzedaży i wartość magazynu (FIFO)

export interface FifoReport {
  from: string
  to: string
  /** Koszt własny sprzedaży w okresie (wydania z faktur sprzedaży) */
  cogs: number
  /** Koszt wydań na budowy / inne wydania w okresie */
  otherIssues: number
  stockValue: number
  shortages: { item: string; date: string; qty: number; invoice: string | null }[]
  unpricedQty: number
  unmatched: number
  items: { id: string; name: string; unit: string; stock: number; value: number; soldQty: number; cogs: number }[]
  invoices: { saleRef: string; number: string | null; date: string; cogs: number }[]
}

export async function fifoReport(companyId: string, from: string, to: string): Promise<FifoReport> {
  const supabase = createServiceRoleClient()
  const moves: (FifoMove & { sale_ref: string | null; invoice_number: string | null })[] = []
  for (let page = 0; page < 100; page++) {
    const { data, error } = await supabase
      .from('warehouse_moves')
      .select('id, item_id, kind, qty, move_date, created_at, unit_price, sale_ref, invoice_number')
      .eq('company_id', companyId)
      .lte('move_date', to)
      .order('move_date')
      .order('id')
      .range(page * 1000, page * 1000 + 999)
    if (error) throw new Error(error.message)
    for (const m of data ?? [])
      moves.push({ ...m, qty: num(m.qty), unit_price: m.unit_price == null ? null : num(m.unit_price) } as FifoMove & {
        sale_ref: string | null
        invoice_number: string | null
      })
    if ((data?.length ?? 0) < 1000) break
  }
  const { data: items } = await allRows(
    supabase.from('warehouse_items').select('id, name, unit').eq('company_id', companyId),
  )
  const itemName = new Map((items ?? []).map(i => [i.id as string, { name: i.name as string, unit: i.unit as string }]))
  const byId = new Map(moves.map(m => [m.id, m]))
  const res = fifoAll(moves)
  const report: FifoReport = {
    from,
    to,
    cogs: 0,
    otherIssues: 0,
    stockValue: 0,
    shortages: [],
    unpricedQty: 0,
    unmatched: 0,
    items: [],
    invoices: [],
  }
  const perInvoice = new Map<string, { number: string | null; date: string; cogs: number }>()
  for (const [itemId, r] of res) {
    let soldQty = 0
    let cogs = 0
    for (const is of r.issues) {
      if (is.date < from || is.date > to) continue
      const mv = byId.get(is.moveId)
      if (mv?.sale_ref) {
        soldQty += is.qty
        cogs += is.cost
        const inv = perInvoice.get(mv.sale_ref) ?? { number: mv.invoice_number, date: is.date, cogs: 0 }
        inv.cogs += is.cost
        perInvoice.set(mv.sale_ref, inv)
      } else report.otherIssues += is.cost
      report.unpricedQty += is.unpricedQty
      if (is.shortQty > 0)
        report.shortages.push({
          item: itemName.get(itemId)?.name ?? '?',
          date: is.date,
          qty: is.shortQty,
          invoice: mv?.invoice_number ?? null,
        })
    }
    report.cogs += cogs
    report.stockValue += r.value
    const meta = itemName.get(itemId)
    if (meta && (r.stock !== 0 || soldQty > 0))
      report.items.push({
        id: itemId,
        name: meta.name,
        unit: meta.unit,
        stock: r.stock,
        value: r.value,
        soldQty: r4(soldQty),
        cogs: round2(cogs),
      })
  }
  report.cogs = round2(report.cogs)
  report.otherIssues = round2(report.otherIssues)
  report.stockValue = round2(report.stockValue)
  report.unpricedQty = r4(report.unpricedQty)
  report.items.sort((a, b) => b.cogs - a.cogs || b.value - a.value)
  report.invoices = [...perInvoice.entries()]
    .map(([saleRef, v]) => ({ saleRef, number: v.number, date: v.date, cogs: round2(v.cogs) }))
    .sort((a, b) => a.date.localeCompare(b.date))
  const { count } = await supabase
    .from('warehouse_sale_scans')
    .select('sale_ref', { count: 'exact', head: true })
    .eq('company_id', companyId)
    .neq('unmatched', '[]')
  report.unmatched = count ?? 0
  return report
}

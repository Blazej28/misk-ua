import { createServiceRoleClient } from '@/lib/supabase/server'
import { fetchAll, allRows } from '@/lib/supabase/fetch-all'
import { parseFaXml } from '@/lib/ksef/fa-xml'
import { lineUnitNet, materialName, purchaseKey } from '@/lib/invoicing/purchase-materials'
import { isWarehouseLine, warehouseCategory, warehouseUnit } from './classify'
import { foodWarehouseCategory, isFoodBusiness, isFoodNonStock } from './classify-food'
import { isItBusiness, itWarehouseCategory } from './classify-it'
import { todayInCountry } from '@/lib/today'

export const warehouseMissing = (m: string) =>
  /warehouse_items|warehouse_moves|warehouse_scans/.test(m) && /does not exist|schema cache|Could not find/i.test(m)
export const WAREHOUSE_SQL_HINT = 'Uruchom w Supabase skrypt scripts/082-magazyn-z-faktur.sql'
export const WAREHOUSE_083_HINT = 'Uruchom w Supabase skrypt scripts/083-magazyn-budowy-remanent.sql'

/** Czy baza ma kolumny z 083 (wydania z przypisań do budów, remanent). */
export async function hasWarehouse083(): Promise<boolean> {
  const { error } = await createServiceRoleClient().from('warehouse_moves').select('project_id, auto').limit(1)
  return !error
}

export interface WarehouseItem {
  id: string
  name: string
  unit: string
  category: string | null
  hidden: boolean
  min_qty: number | null
  last_price: number | null
  last_purchase_at: string | null
  /** Stan: przyjęcia − wydania ± inwentaryzacja */
  stock: number
  received: number
  issued: number
  /** Średnia cena zakupu (ważona ilością) */
  avg_price: number | null
  purchases: number
  /** Inne opisy z faktur dołączone do tej pozycji („ten sam, inaczej opisany”) */
  aliases?: string[]
  created_at?: string
  /** Materiał w kalkulacji ofert, do którego podpięty jest ten produkt z faktur */
  material?: { id: string; name: string; price_net: number; package_qty: number; unit: string } | null
}

export interface WarehouseMove {
  id: string
  item_id: string
  kind: 'in' | 'out' | 'inventory'
  qty: number
  move_date: string
  unit_price: number | null
  ksef_invoice_id: string | null
  invoice_number: string | null
  /** Budowa (projekt), na którą zeszło wydanie */
  project_id?: string | null
  /** Wydanie liczone automatycznie z przypisania faktury do budowy */
  auto?: boolean
  /** Korekta z zamkniętego remanentu */
  stocktake_id?: string | null
  /** Zwrot do dostawcy / uszkodzony / przeterminowany / inna strata (wydanie 'out'), lib/warehouse/losses-core.ts */
  loss_reason?: 'return_supplier' | 'damaged' | 'expired' | 'other' | null
  /** Termin ważności partii (przyjęcie 'in') */
  expiry_date?: string | null
  seller_name: string | null
  target: string | null
  note: string | null
  created_at: string
}

export interface WarehouseCoverage {
  invoices: number
  withXml: number
  scanned: number
}

const r4 = (x: number) => Math.round(x * 10000) / 10000
const num = (v: unknown) => {
  const x = Number(
    String(v ?? '')
      .replace(/\s/g, '')
      .replace(',', '.'),
  )
  return Number.isFinite(x) ? x : 0
}

export async function warehouseCoverage(companyId: string): Promise<WarehouseCoverage> {
  const supabase = createServiceRoleClient()
  const base = () =>
    supabase
      .from('ksef_imported_invoices')
      .select('id', { count: 'exact', head: true })
      .eq('company_id', companyId)
      .eq('subject_type', 'Subject2')
  const [all, xml, scans] = await Promise.all([
    base(),
    base().not('xml_content', 'is', null),
    supabase
      .from('warehouse_scans')
      .select('ksef_invoice_id', { count: 'exact', head: true })
      .eq('company_id', companyId),
  ])
  for (const r of [all, xml, scans]) if (r.error) throw new Error(r.error.message)
  return { invoices: all.count ?? 0, withXml: xml.count ?? 0, scanned: scans.count ?? 0 }
}

/** Pozycje magazynu ze stanem, cenami i powiązanym materiałem kalkulacji. */
export async function loadWarehouse(companyId: string, asOf?: string | null): Promise<WarehouseItem[]> {
  const supabase = createServiceRoleClient()
  // Ruchy stronami: stan liczony ze wszystkich ruchów (dawniej ucięte do 1000 – błędne stany, D2-03)
  const movesAll = fetchAll((a, b) => {
    let mq = supabase.from('warehouse_moves').select('item_id, kind, qty, unit_price').eq('company_id', companyId)
    if (asOf) mq = mq.lte('move_date', asOf)
    return mq.order('id').range(a, b)
  }).then(
    data => ({ data, error: null }),
    (e: Error) => ({ data: null, error: { message: e.message } }),
  )
  const [items, moves, links, aliases] = await Promise.all([
    allRows(supabase.from('warehouse_items').select('*').eq('company_id', companyId).order('category').order('name')),
    movesAll,
    allRows(
      supabase
        .from('costing_purchase_links')
        .select('purchase_key, costing_materials(id, name, price_net, package_qty, unit)')
        .eq('company_id', companyId),
      { key: ['company_id', 'purchase_key'] },
    ),
    allRows(supabase.from('warehouse_item_aliases').select('item_id, item_key, name').eq('company_id', companyId)),
  ])
  // aliasy (085) mogą jeszcze nie istnieć
  const aliasByItem = new Map<string, { key: string; name: string }[]>()
  for (const a of (aliases.error ? [] : aliases.data) ?? []) {
    const list = aliasByItem.get(a.item_id as string) ?? []
    list.push({ key: a.item_key as string, name: (a.name as string | null) ?? (a.item_key as string) })
    aliasByItem.set(a.item_id as string, list)
  }
  if (items.error) throw new Error(items.error.message)
  if (moves.error) throw new Error(moves.error.message)
  // kalkulacja cen może nie być włączona (brak tabel): magazyn działa bez niej
  const matByKey = new Map<string, WarehouseItem['material']>()
  for (const l of (links.error ? [] : links.data) ?? []) {
    const m = (Array.isArray(l.costing_materials) ? l.costing_materials[0] : l.costing_materials) as Record<
      string,
      unknown
    > | null
    if (m)
      matByKey.set(l.purchase_key as string, {
        id: m.id as string,
        name: m.name as string,
        price_net: num(m.price_net),
        package_qty: num(m.package_qty),
        unit: m.unit as string,
      })
  }
  const agg = new Map<string, { in: number; out: number; inv: number; value: number; pq: number; n: number }>()
  for (const mv of moves.data ?? []) {
    const a = agg.get(mv.item_id as string) ?? { in: 0, out: 0, inv: 0, value: 0, pq: 0, n: 0 }
    const q = num(mv.qty)
    if (mv.kind === 'in') {
      a.in += q
      a.n++
      if (mv.unit_price != null && q > 0) {
        a.value += q * num(mv.unit_price)
        a.pq += q
      }
    } else if (mv.kind === 'out') a.out += q
    else a.inv += q
    agg.set(mv.item_id as string, a)
  }
  return (items.data ?? []).map(it => {
    const a = agg.get(it.id as string) ?? { in: 0, out: 0, inv: 0, value: 0, pq: 0, n: 0 }
    return {
      id: it.id as string,
      name: it.name as string,
      unit: it.unit as string,
      category: (it.category as string | null) ?? null,
      hidden: !!it.hidden,
      min_qty: it.min_qty == null ? null : num(it.min_qty),
      last_price: it.last_price == null ? null : num(it.last_price),
      last_purchase_at: (it.last_purchase_at as string | null) ?? null,
      stock: r4(a.in - a.out + a.inv),
      received: r4(a.in),
      issued: r4(a.out),
      avg_price: a.pq > 0 ? Math.round((a.value / a.pq) * 100) / 100 : null,
      purchases: a.n,
      material:
        matByKey.get(it.item_key as string) ??
        aliasByItem
          .get(it.id as string)
          ?.map(a => matByKey.get(a.key))
          .find(Boolean) ??
        null,
      aliases: aliasByItem.get(it.id as string)?.map(a => a.name) ?? [],
      created_at: (it.created_at as string | undefined) ?? undefined,
    }
  })
}

export async function loadMoves(companyId: string, itemId: string): Promise<WarehouseMove[]> {
  const supabase = createServiceRoleClient()
  const { data, error } = await supabase
    .from('warehouse_moves')
    .select('*')
    .eq('company_id', companyId)
    .eq('item_id', itemId)
    .order('move_date', { ascending: false })
    .order('created_at', { ascending: false })
    .limit(500)
  if (error) throw new Error(error.message)
  return (data ?? []).map(m => ({
    ...m,
    qty: num(m.qty),
    unit_price: m.unit_price == null ? null : num(m.unit_price),
  })) as WarehouseMove[]
}

/**
 * Faktura odrzucona („To nie moja faktura”) albo przywrócona: usuwa jej przyjęcia z magazynu i ślad przeglądu.
 * Następny przegląd czyta ją od nowa: odrzuconą pomija, przywróconą znów przyjmuje na stan.
 */
export async function forgetInvoiceInWarehouse(companyId: string, invoiceId: string): Promise<void> {
  const supabase = createServiceRoleClient()
  const { data: own, error: oe } = await supabase
    .from('warehouse_moves')
    .select('item_id, created_at')
    .eq('company_id', companyId)
    .eq('ksef_invoice_id', invoiceId)
  if (oe) throw new Error(oe.message)
  const items = [...new Set((own ?? []).map(m => m.item_id as string))]
  let gone = items
  if (items.length) {
    // Policzone po dostawie (inwentaryzacja, remanent): policzona ilość jest już prawdziwa, więc zostaje bez zmian
    const since = own!.map(m => m.created_at as string).sort()[0]
    const { data: counted, error: ce } = await allRows<{ item_id: string }>(
      supabase
        .from('warehouse_moves')
        .select('item_id')
        .eq('company_id', companyId)
        .eq('kind', 'inventory')
        .in('item_id', items)
        .gte('created_at', since),
    )
    if (ce) throw new Error(ce.message)
    const keep = new Set((counted ?? []).map(m => m.item_id))
    gone = items.filter(id => !keep.has(id))
  }
  if (gone.length) {
    const { error } = await supabase
      .from('warehouse_moves')
      .delete()
      .eq('company_id', companyId)
      .eq('ksef_invoice_id', invoiceId)
      .in('item_id', gone)
    if (error) throw new Error(error.message)
  }
  const { error: se } = await supabase
    .from('warehouse_scans')
    .delete()
    .eq('company_id', companyId)
    .eq('ksef_invoice_id', invoiceId)
  if (se) throw new Error(se.message)
  // Cena „z ostatniej faktury” wraca do poprzedniej dostawy
  for (const itemId of gone) {
    const { data: last, error: le } = await supabase
      .from('warehouse_moves')
      .select('unit_price, move_date')
      .eq('item_id', itemId)
      .eq('kind', 'in')
      .not('ksef_invoice_id', 'is', null)
      .not('unit_price', 'is', null)
      .order('move_date', { ascending: false })
      .limit(1)
      .maybeSingle()
    if (le) throw new Error(le.message)
    const { error: ue } = await supabase
      .from('warehouse_items')
      .update({
        last_price: last?.unit_price ?? null,
        last_purchase_at: last?.move_date ?? null,
        updated_at: new Date().toISOString(),
      })
      .eq('id', itemId)
    if (ue) throw new Error(ue.message)
  }
}

/**
 * Przegląda faktury zakupowe z treścią XML, których magazyn jeszcze nie widział: każda pozycja towarowa
 * (bez usług, paliwa, mediów, korekt) to przyjęcie na stan z ceną netto za jednostkę z faktury.
 */
export async function scanWarehouseInvoices(
  companyId: string,
  limit = 150,
): Promise<{ scanned: number; lines: number; items: number; remaining: number }> {
  const supabase = createServiceRoleClient()
  const { data: done, error: de } = await allRows(
    supabase.from('warehouse_scans').select('ksef_invoice_id').eq('company_id', companyId),
    { key: 'ksef_invoice_id' },
  )
  if (de) throw new Error(de.message)
  const doneIds = new Set((done ?? []).map(d => d.ksef_invoice_id as string))
  const { data: ids, error: ie } = await allRows(
    supabase
      .from('ksef_imported_invoices')
      .select('id')
      .eq('company_id', companyId)
      .eq('subject_type', 'Subject2')
      .not('xml_content', 'is', null)
      .order('issue_date', { ascending: true }),
  )
  if (ie) throw new Error(ie.message)
  const todo = (ids ?? []).map(r => r.id as string).filter(id => !doneIds.has(id))
  const batch = todo.slice(0, limit)

  const v083 = await hasWarehouse083()
  // sklep spożywczy / cukiernia / gastronomia (PKD): kategorie spożywcze zamiast budowlanych
  const { data: comp } = await supabase
    .from('companies')
    .select('pkd_main, pkd_codes')
    .eq('id', companyId)
    .maybeSingle()
  const food = isFoodBusiness(comp ?? null)
  const itCompany = !food && isItBusiness(comp ?? null)
  const categoryFor = (name: string) => {
    if (itCompany) return { category: itWarehouseCategory(name) }
    if (!food) return { category: warehouseCategory(name) }
    const category = foodWarehouseCategory(name)
    return isFoodNonStock(category) ? { category, hidden: true } : { category }
  }
  const { data: existing, error: ee } = await allRows(
    supabase.from('warehouse_items').select('id, item_key, last_purchase_at').eq('company_id', companyId),
  )
  if (ee) throw new Error(ee.message)
  const itemByKey = new Map(
    (existing ?? []).map(i => [
      i.item_key as string,
      { id: i.id as string, last: (i.last_purchase_at as string | null) ?? '' },
    ]),
  )
  // opisy dołączone do innej pozycji („ten sam, inaczej opisany”): nowe dostawy trafiają do niej
  const { data: aliasRows, error: ae } = await allRows(
    supabase.from('warehouse_item_aliases').select('item_key, item_id').eq('company_id', companyId),
  )
  if (!ae) {
    const byId = new Map([...itemByKey.values()].map(v => [v.id, v]))
    for (const a of aliasRows ?? []) {
      const target = byId.get(a.item_id as string)
      if (target) itemByKey.set(a.item_key as string, target)
    }
  }
  let lines = 0
  let newItems = 0

  for (let i = 0; i < batch.length; i += 25) {
    const chunk = batch.slice(i, i + 25)
    const { data: invs, error } = await supabase
      .from('ksef_imported_invoices')
      .select('id, invoice_number, seller_name, issue_date, xml_content, review_status')
      .in('id', chunk)
    if (error) throw new Error(error.message)
    const moves: Record<string, unknown>[] = []
    const scans: Record<string, unknown>[] = []
    const lastPrice = new Map<string, { price: number; date: string }>()
    for (const inv of invs ?? []) {
      let count = 0
      try {
        if (inv.review_status === 'rejected' || inv.review_status === 'hidden') throw new Error('skip')
        const fa = parseFaXml(String(inv.xml_content))
        if (/^KOR/.test(fa.kind ?? '') || (fa.currency || 'UAH') !== 'UAH') throw new Error('skip')
        const date = (inv.issue_date as string | null) ?? fa.issueDate ?? todayInCountry()
        for (const l of fa.lines) {
          if (l.before || !l.name || !isWarehouseLine(l.name, l.unit)) continue
          const qty = num(l.qty)
          if (!(qty > 0)) continue
          const key = purchaseKey(l.name)
          let item = itemByKey.get(key)
          if (!item) {
            const { data: ins, error: ce } = await supabase
              .from('warehouse_items')
              .upsert(
                {
                  company_id: companyId,
                  item_key: key,
                  name: materialName(l.name),
                  unit: warehouseUnit(l.unit),
                  ...categoryFor(l.name),
                },
                { onConflict: 'company_id,item_key' },
              )
              .select('id')
              .single()
            if (ce) throw new Error(ce.message)
            item = { id: ins.id as string, last: '' }
            itemByKey.set(key, item)
            newItems++
          }
          const price = lineUnitNet(l)
          const lineNo = Number.parseInt(l.no, 10)
          moves.push({
            company_id: companyId,
            item_id: item.id,
            kind: 'in',
            qty: r4(qty),
            move_date: date,
            unit_price: price && price > 0 ? r4(price) : null,
            ksef_invoice_id: inv.id,
            line_no: Number.isFinite(lineNo) ? lineNo : count + 1,
            invoice_number: (inv.invoice_number as string | null) ?? fa.number ?? null,
            seller_name: (inv.seller_name as string | null) ?? fa.seller.name ?? null,
            note: l.name.slice(0, 500),
          })
          if (price && price > 0 && date >= item.last && date >= (lastPrice.get(item.id)?.date ?? ''))
            lastPrice.set(item.id, { price: r4(price), date })
          count++
        }
      } catch (e) {
        if ((e as Error).message !== 'skip' && /warehouse_/.test((e as Error).message)) throw e
        /* nieczytelny XML, korekta albo faktura odrzucona: przejrzana bez pozycji */
      }
      scans.push({ ksef_invoice_id: inv.id, company_id: companyId, lines: count })
      lines += count
    }
    if (moves.length) {
      const { error: me } = await supabase
        .from('warehouse_moves')
        .upsert(moves, { onConflict: v083 ? 'ksef_invoice_id,line_no,kind,auto' : 'ksef_invoice_id,line_no' })
      if (me) throw new Error(me.message)
    }
    for (const [id, p] of lastPrice) {
      const { error: ue } = await supabase
        .from('warehouse_items')
        .update({ last_price: p.price, last_purchase_at: p.date, updated_at: new Date().toISOString() })
        .eq('id', id)
      if (ue) throw new Error(ue.message)
      for (const v of itemByKey.values()) if (v.id === id) v.last = p.date
    }
    if (scans.length) {
      const { error: se } = await supabase.from('warehouse_scans').upsert(scans, { onConflict: 'ksef_invoice_id' })
      if (se) throw new Error(se.message)
    }
  }
  return { scanned: batch.length, lines, items: newItems, remaining: todo.length - batch.length }
}

/** Wydanie z magazynu (na budowę / zlecenie). */
export async function issueItem(
  companyId: string,
  userId: string,
  input: {
    item_id: string
    qty: number
    date?: string | null
    target?: string | null
    note?: string | null
    project_id?: string | null
    /** Zwrot / strata zamiast wydania na budowę (bez projektu) */
    loss_reason?: 'return_supplier' | 'damaged' | 'expired' | 'other' | null
  },
): Promise<void> {
  if (!(input.qty > 0)) throw new Error('Podaj ilość większą od zera')
  if (input.loss_reason) input.project_id = null
  const supabase = createServiceRoleClient()
  const { data: it } = await supabase
    .from('warehouse_items')
    .select('id')
    .eq('id', input.item_id)
    .eq('company_id', companyId)
    .maybeSingle()
  if (!it) throw new Error('Nie znaleziono pozycji magazynu')
  let target = input.target?.trim().slice(0, 200) || null
  const extra: Record<string, unknown> = {}
  if (input.project_id) {
    const { data: pr } = await supabase
      .from('projects')
      .select('id, name')
      .eq('id', input.project_id)
      .eq('company_id', companyId)
      .maybeSingle()
    if (!pr) throw new Error('Nie znaleziono budowy (projektu)')
    extra.project_id = pr.id
    target = target || ((pr.name as string) ?? '').slice(0, 200) || null
  }
  if (input.loss_reason) extra.loss_reason = input.loss_reason
  const { error } = await supabase.from('warehouse_moves').insert({
    ...extra,
    company_id: companyId,
    item_id: input.item_id,
    kind: 'out',
    qty: r4(input.qty),
    move_date: input.date || todayInCountry(),
    target,
    note: input.note?.trim().slice(0, 500) || null,
    created_by: userId,
  })
  if (error) throw new Error(error.message)
}

/** Inwentaryzacja: ustawia stan na policzoną ilość (ruch korygujący o różnicę). */
export async function setCountedStock(
  companyId: string,
  userId: string,
  input: { item_id: string; counted: number; note?: string | null },
): Promise<number> {
  if (!(input.counted >= 0)) throw new Error('Podaj policzoną ilość (0 lub więcej)')
  const items = await loadWarehouse(companyId)
  const it = items.find(i => i.id === input.item_id)
  if (!it) throw new Error('Nie znaleziono pozycji magazynu')
  const delta = r4(input.counted - it.stock)
  if (delta === 0) return 0
  const supabase = createServiceRoleClient()
  const { error } = await supabase.from('warehouse_moves').insert({
    company_id: companyId,
    item_id: input.item_id,
    kind: 'inventory',
    qty: delta,
    move_date: todayInCountry(),
    note: (input.note?.trim() || `Inwentaryzacja: policzono ${input.counted} ${it.unit}`).slice(0, 500),
    created_by: userId,
  })
  if (error) throw new Error(error.message)
  return delta
}

/** Cofnięcie ręcznego ruchu (wydanie / inwentaryzacja). Przyjęć z faktur ani wydań z przypisań do budów nie usuwamy. */
export async function deleteManualMove(companyId: string, moveId: string): Promise<void> {
  const supabase = createServiceRoleClient()
  const { data: mv } = await supabase
    .from('warehouse_moves')
    .select('*')
    .eq('id', moveId)
    .eq('company_id', companyId)
    .maybeSingle()
  if (!mv) throw new Error('Nie znaleziono ruchu')
  if (mv.auto)
    throw new Error(
      'Nie znaleziono ręcznego ruchu: to wydanie wynika z przypisania faktury do budowy, zmień przypisanie w fakturze',
    )
  if (mv.sale_ref?.startsWith('danie:'))
    throw new Error('Nie znaleziono ręcznego ruchu: to zużycie ze sprzedaży dań, cofnij sprzedaż w Recepturach')
  if (mv.stocktake_id) throw new Error('Nie znaleziono ręcznego ruchu: to korekta z zamkniętego remanentu')
  const { error } = await supabase
    .from('warehouse_moves')
    .delete()
    .eq('id', moveId)
    .eq('company_id', companyId)
    .in('kind', ['out', 'inventory'])
  if (error) throw new Error(error.message)
}

/** Zmiana pozycji: nazwa, kategoria, stan minimalny, ukrycie (np. rzeczy, których nie śledzimy). */
export async function updateItem(
  companyId: string,
  itemId: string,
  patch: { name?: unknown; category?: unknown; min_qty?: unknown; hidden?: unknown },
): Promise<void> {
  const row: Record<string, unknown> = { updated_at: new Date().toISOString() }
  if (typeof patch.name === 'string' && patch.name.trim()) row.name = patch.name.trim().slice(0, 200)
  if (typeof patch.category === 'string') row.category = patch.category.trim().slice(0, 100) || null
  if (patch.min_qty === null || patch.min_qty === '') row.min_qty = null
  else if (patch.min_qty !== undefined && num(patch.min_qty) >= 0) row.min_qty = num(patch.min_qty)
  if (typeof patch.hidden === 'boolean') row.hidden = patch.hidden
  const supabase = createServiceRoleClient()
  const { error } = await supabase.from('warehouse_items').update(row).eq('id', itemId).eq('company_id', companyId)
  if (error) throw new Error(error.message)
}

/**
 * Łączy pozycję „from” z „to” (ten sam produkt inaczej opisany na fakturach): ruchy, remanenty i opisy przechodzą do „to”,
 * a opis „from” zostaje zapamiętany, więc kolejne dostawy z nim trafiają od razu do „to”. Jednostki muszą się zgadzać.
 */
export async function mergeItems(companyId: string, userId: string, fromId: string, toId: string): Promise<void> {
  if (!fromId || !toId || fromId === toId) throw new Error('Podaj dwie różne pozycje')
  const supabase = createServiceRoleClient()
  const { data: rows, error } = await supabase
    .from('warehouse_items')
    .select('*')
    .eq('company_id', companyId)
    .in('id', [fromId, toId])
  if (error) throw new Error(error.message)
  const from = rows?.find(r => r.id === fromId)
  const to = rows?.find(r => r.id === toId)
  if (!from || !to) throw new Error('Nie znaleziono pozycji magazynu')
  if (from.unit !== to.unit)
    throw new Error(
      `Podaj pozycję w tej samej jednostce (${from.unit} ≠ ${to.unit}), inaczej stany by się nie zgadzały`,
    )
  const check = (r: { error: { message: string } | null }) => {
    if (r.error) throw new Error(r.error.message)
  }
  // opis „from” i jego wcześniejsze opisy wskazują teraz na „to”
  check(
    await supabase
      .from('warehouse_item_aliases')
      .upsert(
        { company_id: companyId, item_key: from.item_key, item_id: toId, name: from.name, created_by: userId },
        { onConflict: 'company_id,item_key' },
      ),
  )
  check(await supabase.from('warehouse_item_aliases').update({ item_id: toId }).eq('item_id', fromId))
  check(
    await supabase.from('warehouse_moves').update({ item_id: toId }).eq('item_id', fromId).eq('company_id', companyId),
  )
  // remanenty: wiersz „from” dopisujemy do wiersza „to” albo przepinamy
  const { data: lines } = await supabase.from('warehouse_stocktake_lines').select('*').in('item_id', [fromId, toId])
  for (const l of (lines ?? []).filter(x => x.item_id === fromId)) {
    const twin = (lines ?? []).find(x => x.item_id === toId && x.stocktake_id === l.stocktake_id)
    if (twin) {
      const add = (a: unknown, b: unknown) => (a == null && b == null ? null : Number(a ?? 0) + Number(b ?? 0))
      check(
        await supabase
          .from('warehouse_stocktake_lines')
          .update({ expected: add(twin.expected, l.expected), counted: add(twin.counted, l.counted) })
          .eq('id', twin.id),
      )
      check(await supabase.from('warehouse_stocktake_lines').delete().eq('id', l.id))
    } else check(await supabase.from('warehouse_stocktake_lines').update({ item_id: toId }).eq('id', l.id))
  }
  // materiał ofert podpięty do opisu „from” obsługuje też „to”, jeśli „to” nie ma własnego
  const { data: links } = await supabase
    .from('costing_purchase_links')
    .select('purchase_key, material_id')
    .eq('company_id', companyId)
    .in('purchase_key', [from.item_key, to.item_key])
  const fromLink = links?.find(l => l.purchase_key === from.item_key)
  if (fromLink && !links?.some(l => l.purchase_key === to.item_key)) {
    await supabase
      .from('costing_purchase_links')
      .upsert(
        { company_id: companyId, purchase_key: to.item_key, material_id: fromLink.material_id },
        { onConflict: 'company_id,purchase_key' },
      )
  }
  const patch: Record<string, unknown> = { updated_at: new Date().toISOString() }
  if ((from.last_purchase_at ?? '') > (to.last_purchase_at ?? '')) {
    patch.last_price = from.last_price
    patch.last_purchase_at = from.last_purchase_at
  }
  if (to.min_qty == null && from.min_qty != null) patch.min_qty = from.min_qty
  check(await supabase.from('warehouse_items').update(patch).eq('id', toId))
  check(await supabase.from('warehouse_items').delete().eq('id', fromId))
}

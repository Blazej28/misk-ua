import { APP_LOCALE } from '@/lib/country'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { parseFaXml } from '@/lib/ksef/fa-xml'
import { loadCostingSettings } from './costing-store'
import { recomputeKitProducts } from './materials-store'
import {
  isMaterialLine,
  lineUnitNet,
  linkRuleFor,
  materialCategory,
  materialName,
  parsePackage,
  purchaseKey,
} from './purchase-materials'
import { round2 } from '@/lib/utils'
import { allRows } from '@/lib/supabase/fetch-all'

export const purchasesMissing = (m: string) =>
  /costing_material_purchases|costing_purchase_scans|costing_purchase_links|purchase_key|pending_price|pending_ref|last_purchase_ref/.test(
    m,
  ) && /does not exist|schema cache|Could not find/i.test(m)
export const PURCHASES_SQL_HINT =
  'Uruchom w Supabase skrypty scripts/079-ceny-materialow-z-faktur.sql i scripts/081-wspolne-ceny-materialow.sql'

export interface PurchaseCoverage {
  /** Faktury zakupowe w KSeF */
  invoices: number
  /** …z pobraną treścią (XML z pozycjami) */
  withXml: number
  /** …już przejrzane pod kątem materiałów */
  scanned: number
  /** Pozycje z materiałami znalezione na fakturach */
  lines: number
  /** Materiały z ceną z faktury */
  materials: number
  /** Nowe ceny z faktur czekające na decyzję */
  pending: number
}

export async function purchaseCoverage(companyId: string): Promise<PurchaseCoverage> {
  const supabase = createServiceRoleClient()
  const base = () =>
    supabase
      .from('ksef_imported_invoices')
      .select('id', { count: 'exact', head: true })
      .eq('company_id', companyId)
      .eq('subject_type', 'Subject2')
  const [all, xml, scans, lines, mats, pend] = await Promise.all([
    base(),
    base().not('xml_content', 'is', null),
    supabase
      .from('costing_purchase_scans')
      .select('ksef_invoice_id', { count: 'exact', head: true })
      .eq('company_id', companyId),
    supabase
      .from('costing_material_purchases')
      .select('id', { count: 'exact', head: true })
      .eq('company_id', companyId),
    allRows(supabase.from('costing_purchase_links').select('material_id').eq('company_id', companyId), {
      key: ['company_id', 'purchase_key'],
    }),
    supabase
      .from('costing_materials')
      .select('id', { count: 'exact', head: true })
      .eq('company_id', companyId)
      .not('pending_price', 'is', null),
  ])
  for (const r of [all, xml, scans, lines, mats, pend]) if (r.error) throw new Error(r.error.message)
  return {
    invoices: all.count ?? 0,
    withXml: xml.count ?? 0,
    scanned: scans.count ?? 0,
    lines: lines.count ?? 0,
    materials: new Set((mats.data ?? []).map(m => m.material_id)).size,
    pending: pend.count ?? 0,
  }
}

const pl = (n: number) => n.toLocaleString(APP_LOCALE, { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const r4 = (x: number) => Math.round(x * 10000) / 10000

/**
 * Przegląda faktury zakupowe z treścią XML, których jeszcze nie przejrzano (po `limit` naraz),
 * zapisuje pozycje z materiałami i aktualizuje ceny materiałów (propozycje na czerwono).
 */
export async function scanPurchaseInvoices(
  companyId: string,
  limit = 150,
): Promise<{ scanned: number; lines: number; created: number; pending: number; remaining: number }> {
  const supabase = createServiceRoleClient()
  const { data: done, error: de } = await allRows(
    supabase.from('costing_purchase_scans').select('ksef_invoice_id').eq('company_id', companyId),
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

  let lines = 0
  const touched = new Set<string>()
  for (let i = 0; i < batch.length; i += 25) {
    const chunk = batch.slice(i, i + 25)
    const { data: invs, error } = await supabase
      .from('ksef_imported_invoices')
      .select('id, invoice_number, seller_name, issue_date, xml_content, review_status')
      .in('id', chunk)
    if (error) throw new Error(error.message)
    const purchases: Record<string, unknown>[] = []
    const scans: Record<string, unknown>[] = []
    for (const inv of invs ?? []) {
      let count = 0
      try {
        if (inv.review_status === 'rejected') throw new Error('skip')
        const fa = parseFaXml(String(inv.xml_content))
        // korekty mają w pozycjach różnice albo stan sprzed korekty — nie są ceną zakupu
        if (!/^KOR/.test(fa.kind ?? '') && (fa.currency || 'UAH') === 'UAH') {
          for (const l of fa.lines) {
            if (l.before || !l.name || !isMaterialLine(l.name, l.unit)) continue
            const unitNet = lineUnitNet(l)
            if (!unitNet || unitNet <= 0) continue
            const pkg = parsePackage(l.name, l.unit)
            const lineNo = Number.parseInt(l.no, 10)
            purchases.push({
              company_id: companyId,
              ksef_invoice_id: inv.id,
              line_no: Number.isFinite(lineNo) ? lineNo : count + 1,
              invoice_number: inv.invoice_number ?? fa.number ?? null,
              seller_name: inv.seller_name ?? fa.seller.name ?? null,
              issue_date: inv.issue_date ?? fa.issueDate ?? null,
              line_name: l.name.slice(0, 500),
              purchase_key: purchaseKey(l.name),
              unit: l.unit ?? null,
              quantity: Number(String(l.qty ?? '').replace(',', '.')) || null,
              unit_net: r4(unitNet),
              package_qty: pkg.qty,
              package_unit: pkg.unit,
            })
            touched.add(purchaseKey(l.name))
            count++
          }
        }
      } catch {
        /* nieczytelny XML albo faktura odrzucona: oznaczamy jako przejrzaną bez pozycji */
      }
      scans.push({ ksef_invoice_id: inv.id, company_id: companyId, material_lines: count })
      lines += count
    }
    if (purchases.length) {
      const { error: pe } = await supabase
        .from('costing_material_purchases')
        .upsert(purchases, { onConflict: 'ksef_invoice_id,line_no' })
      if (pe) throw new Error(pe.message)
    }
    if (scans.length) {
      const { error: se } = await supabase
        .from('costing_purchase_scans')
        .upsert(scans, { onConflict: 'ksef_invoice_id' })
      if (se) throw new Error(se.message)
    }
  }

  // podpięcia i ceny liczymy zawsze (także bez nowych faktur: mogły dojść nowe reguły albo ogólne materiały)
  const res = await syncPurchaseMaterials(companyId)
  return { scanned: batch.length, lines, ...res, remaining: todo.length - batch.length }
}

interface PurchaseRow {
  ksef_invoice_id: string
  line_no: number
  invoice_number: string | null
  seller_name: string | null
  issue_date: string | null
  line_name: string
  purchase_key: string
  unit_net: number
  package_qty: number
  package_unit: string
}

interface MatRow {
  id: string
  name: string
  unit: string
  package_qty: number
  price_net: number
  source: string
  last_purchase_ref: string | null
  pending_ref: string | null
}

const ref = (r: PurchaseRow) => `${r.ksef_invoice_id}:${r.line_no}`

/** Cena za opakowanie materiału z pozycji faktury: cena za jednostkę (kg, l, m²…) · ilość w opakowaniu materiału. */
export function priceForMaterial(
  p: Pick<PurchaseRow, 'unit_net' | 'package_qty' | 'package_unit'>,
  m: Pick<MatRow, 'unit' | 'package_qty'>,
): number | null {
  if (p.package_unit !== m.unit) return null
  const q = Number(p.package_qty) || 1
  return round2((Number(p.unit_net) / q) * (Number(m.package_qty) || 1))
}

/** Opis zakupu przy materiale: ostatnia faktura, liczba zakupów, rozpiętość cen. */
export function purchaseNote(rows: PurchaseRow[], m?: Pick<MatRow, 'unit' | 'package_qty'>): string {
  const last = rows[rows.length - 1]
  const prices = rows.map(r => (m ? priceForMaterial(r, m) : null) ?? Number(r.unit_net))
  const min = Math.min(...prices)
  const max = Math.max(...prices)
  const parts = [
    `Z faktury ${last.invoice_number ?? ''} (${last.seller_name ?? 'dostawca'}, ${last.issue_date ?? ''}): „${last.line_name}”, ${pl(Number(last.unit_net))} грн netto`,
    rows.length > 1 ? `zakupów: ${rows.length}, ceny ${pl(min)}–${pl(max)} грн` : '',
  ]
  return parts.filter(Boolean).join('; ').slice(0, 500)
}

export interface PurchaseSummary {
  invoice_id: string
  invoice_number: string | null
  seller_name: string | null
  issue_date: string | null
  line_name: string
  unit_net: number
  count: number
  min: number
  max: number
}

async function loadPurchases(companyId: string): Promise<PurchaseRow[]> {
  const supabase = createServiceRoleClient()
  const { data, error } = await allRows(
    supabase
      .from('costing_material_purchases')
      .select(
        'ksef_invoice_id, line_no, invoice_number, seller_name, issue_date, line_name, purchase_key, unit, unit_net, package_qty, package_unit',
      )
      .eq('company_id', companyId)
      .order('issue_date', { ascending: true })
      .order('created_at', { ascending: true }),
  )
  if (error) throw new Error(error.message)
  // opakowanie liczymy na nowo z nazwy (reguły odczytu mogły się poprawić od czasu przejrzenia faktury)
  return ((data ?? []) as (PurchaseRow & { unit: string | null })[]).map(r => {
    const pkg = parsePackage(r.line_name, r.unit)
    return { ...r, unit_net: Number(r.unit_net), package_qty: pkg.qty, package_unit: pkg.unit }
  })
}

/** Ostatni zakup każdego materiału (po wszystkich podpiętych produktach z faktur), do odnośnika „faktura”. */
export async function purchaseSummaries(companyId: string): Promise<Record<string, PurchaseSummary>> {
  const supabase = createServiceRoleClient()
  const [rows, links, mats] = await Promise.all([
    loadPurchases(companyId),
    allRows(supabase.from('costing_purchase_links').select('purchase_key, material_id').eq('company_id', companyId), {
      key: ['company_id', 'purchase_key'],
    }),
    allRows(supabase.from('costing_materials').select('id, unit, package_qty').eq('company_id', companyId)),
  ])
  if (links.error) throw new Error(links.error.message)
  if (mats.error) throw new Error(mats.error.message)
  const matOf = new Map((links.data ?? []).map(l => [l.purchase_key as string, l.material_id as string]))
  const matById = new Map((mats.data ?? []).map(m => [m.id as string, m as unknown as MatRow]))
  const out: Record<string, PurchaseSummary> = {}
  for (const r of rows) {
    const mid = matOf.get(r.purchase_key)
    if (!mid) continue
    const m = matById.get(mid)
    const p = (m && priceForMaterial(r, m)) ?? Number(r.unit_net)
    const prev = out[mid]
    out[mid] = {
      invoice_id: r.ksef_invoice_id,
      invoice_number: r.invoice_number,
      seller_name: r.seller_name,
      issue_date: r.issue_date,
      line_name: r.line_name,
      unit_net: p,
      count: (prev?.count ?? 0) + 1,
      min: Math.min(prev?.min ?? p, p),
      max: Math.max(prev?.max ?? p, p),
    }
  }
  return out
}

/**
 * Ceny materiałów z zapisanych zakupów.
 * - Produkt z faktury (znormalizowana nazwa) jest podpięty do jednego materiału (costing_purchase_links); do jednego
 *   ogólnego materiału (np. „Fuga cementowa CG2WA”) może być podpiętych wiele produktów. Nowy produkt: znany odpowiednik
 *   (LINK_RULES) albo nowy materiał „z faktury”.
 * - Cena materiału = ostatni zakup przeliczony na jego opakowanie (cena za kg/l/m² · ilość w opakowaniu).
 * - Nowej ceny NIE wpisujemy sami: trafia do „pending_price” i czeka na „Aktualizuj” albo „Pomiń”. Dopiero po
 *   zatwierdzeniu zmieniają się zestawy i cennik (dla nowych ofert). Oferty i faktury mają własne ceny i się nie zmieniają.
 */
export async function syncPurchaseMaterials(companyId: string): Promise<{ created: number; pending: number }> {
  const supabase = createServiceRoleClient()
  const [rows, linksRes, matsRes, kitItemsRes] = await Promise.all([
    loadPurchases(companyId),
    allRows(supabase.from('costing_purchase_links').select('purchase_key, material_id').eq('company_id', companyId), {
      key: ['company_id', 'purchase_key'],
    }),
    allRows(
      supabase
        .from('costing_materials')
        .select('id, name, unit, package_qty, price_net, source, last_purchase_ref, pending_ref')
        .eq('company_id', companyId),
    ),
    allRows(
      supabase
        .from('costing_kit_items')
        .select('material_id, costing_kits!inner(company_id)')
        .eq('costing_kits.company_id', companyId),
    ),
  ])
  for (const r of [linksRes, matsRes, kitItemsRes]) if (r.error) throw new Error(r.error.message)
  const mats = new Map(
    ((matsRes.data ?? []) as unknown as MatRow[]).map(m => [
      m.id,
      { ...m, package_qty: Number(m.package_qty), price_net: Number(m.price_net) },
    ]),
  )
  const byName = new Map([...mats.values()].map(m => [m.name, m]))
  const inKits = new Set((kitItemsRes.data ?? []).map(i => i.material_id as string))
  const link = new Map((linksRes.data ?? []).map(l => [l.purchase_key as string, l.material_id as string]))

  const groups = new Map<string, PurchaseRow[]>()
  for (const r of rows) groups.set(r.purchase_key, [...(groups.get(r.purchase_key) ?? []), r])

  let created = 0
  const fresh = new Set<string>()
  const newLinks: { company_id: string; purchase_key: string; material_id: string }[] = []
  const dropMaterials: string[] = []

  for (const [key, g] of groups) {
    const last = g[g.length - 1]
    const rule = linkRuleFor(last.line_name)
    const target = rule ? (byName.get(rule.material) ?? (rule.rename ? byName.get(rule.rename) : undefined)) : undefined
    const current = link.get(key)
    const currentMat = current ? mats.get(current) : undefined
    if (currentMat) {
      // produkt podpięty wcześniej do osobnego materiału „z faktury”, a teraz jest dla niego ogólny materiał: przepinamy
      if (
        target &&
        target.id !== currentMat.id &&
        currentMat.source === 'faktura' &&
        !inKits.has(currentMat.id) &&
        target.unit === last.package_unit
      ) {
        link.set(key, target.id)
        newLinks.push({ company_id: companyId, purchase_key: key, material_id: target.id })
        if (![...link.values()].includes(currentMat.id)) dropMaterials.push(currentMat.id)
      }
      continue
    }
    if (target && target.unit === last.package_unit) {
      link.set(key, target.id)
      newLinks.push({ company_id: companyId, purchase_key: key, material_id: target.id })
      continue
    }
    const pkgQty = Number(last.package_qty) || 1
    const { data: ins, error: ce } = await supabase
      .from('costing_materials')
      .insert({
        company_id: companyId,
        name: materialName(last.line_name),
        brand: null,
        package_qty: pkgQty,
        unit: last.package_unit,
        price_net: round2(Number(last.unit_net)),
        category: materialCategory(last.line_name),
        source: 'faktura',
        proposal: true,
        note: purchaseNote(g),
        sort: 900,
        purchase_key: key,
        last_purchase_ref: ref(last),
      })
      .select('id, name, unit, package_qty, price_net, source, last_purchase_ref, pending_ref')
      .single()
    if (ce) throw new Error(ce.message)
    const m = { ...(ins as unknown as MatRow), package_qty: pkgQty, price_net: round2(Number(last.unit_net)) }
    mats.set(m.id, m)
    byName.set(m.name, m)
    link.set(key, m.id)
    fresh.add(m.id)
    newLinks.push({ company_id: companyId, purchase_key: key, material_id: m.id })
    created++
  }
  if (newLinks.length) {
    const { error } = await supabase
      .from('costing_purchase_links')
      .upsert(newLinks, { onConflict: 'company_id,purchase_key' })
    if (error) throw new Error(error.message)
  }
  if (dropMaterials.length) {
    const { error } = await supabase.from('costing_materials').delete().in('id', dropMaterials).eq('source', 'faktura')
    if (error) throw new Error(error.message)
    for (const id of dropMaterials) mats.delete(id)
  }

  // ostatni zakup każdego materiału, po wszystkich podpiętych produktach
  const lastByMat = new Map<string, PurchaseRow[]>()
  for (const r of rows) {
    const mid = link.get(r.purchase_key)
    if (mid) lastByMat.set(mid, [...(lastByMat.get(mid) ?? []), r])
  }
  let pending = 0
  for (const [mid, list] of lastByMat) {
    const m = mats.get(mid)
    if (!m || fresh.has(mid)) continue
    const last = list.reduce((a, b) => ((b.issue_date ?? '') >= (a.issue_date ?? '') ? b : a))
    const rf = ref(last)
    if (m.last_purchase_ref === rf || m.pending_ref === rf) continue
    const price = priceForMaterial(last, m)
    if (price === null) continue
    const note = purchaseNote(list, m)
    const update =
      Math.abs(price - m.price_net) < 0.005
        ? { last_purchase_ref: rf, note, pending_price: null, pending_ref: null, pending_note: null, pending_at: null }
        : {
            pending_price: price,
            pending_ref: rf,
            pending_note:
              `Faktura ${last.invoice_number ?? ''} (${last.seller_name ?? 'dostawca'}, ${last.issue_date ?? ''}): „${last.line_name}”`.slice(
                0,
                500,
              ),
            pending_at: new Date().toISOString(),
            pending_invoice_id: last.ksef_invoice_id,
          }
    if ('pending_price' in update && update.pending_price !== null) pending++
    const { error } = await supabase.from('costing_materials').update(update).eq('id', mid)
    if (error) throw new Error(error.message)
  }
  return { created, pending }
}

/**
 * Decyzja o nowej cenie z faktury: „accept” wpisuje ją do materiału (i przelicza zestawy oraz cennik dla nowych ofert),
 * „skip” ją pomija (wróci dopiero przy kolejnym zakupie).
 */
export async function resolvePendingPrice(
  companyId: string,
  materialIds: string[] | 'all',
  action: 'accept' | 'skip',
): Promise<number> {
  const supabase = createServiceRoleClient()
  let q = supabase
    .from('costing_materials')
    .select('id, pending_price, pending_ref, pending_note')
    .eq('company_id', companyId)
    .not('pending_price', 'is', null)
  if (materialIds !== 'all') q = q.in('id', materialIds)
  const { data, error } = await allRows(q)
  if (error) throw new Error(error.message)
  const now = new Date().toISOString()
  for (const m of data ?? []) {
    const { error: ue } = await supabase
      .from('costing_materials')
      .update({
        ...(action === 'accept' ? { price_net: Number(m.pending_price), proposal: false, note: m.pending_note } : {}),
        last_purchase_ref: m.pending_ref,
        pending_price: null,
        pending_ref: null,
        pending_note: null,
        pending_at: null,
        pending_invoice_id: null,
        updated_at: now,
      })
      .eq('id', m.id)
    if (ue) throw new Error(ue.message)
  }
  if (action === 'accept' && data?.length) {
    const settings = await loadCostingSettings(companyId)
    if (settings) await recomputeKitProducts(companyId, settings)
  }
  return data?.length ?? 0
}

/**
 * Łączy materiał (np. osobny produkt z faktury) z innym, ogólnym materiałem tej samej jednostki: produkty z faktur
 * i składniki zestawów przechodzą na materiał docelowy, a łączony materiał znika.
 */
export async function mergeMaterial(companyId: string, fromId: string, toId: string): Promise<void> {
  if (fromId === toId) throw new Error('Wybierz inny materiał')
  const supabase = createServiceRoleClient()
  const { data: ms, error } = await supabase
    .from('costing_materials')
    .select('id, unit')
    .eq('company_id', companyId)
    .in('id', [fromId, toId])
  if (error) throw new Error(error.message)
  const from = ms?.find(m => m.id === fromId)
  const to = ms?.find(m => m.id === toId)
  if (!from || !to) throw new Error('Nie znaleziono materiału')
  if (from.unit !== to.unit)
    throw new Error(`Materiały mają różne jednostki (${from.unit} i ${to.unit}), nie da się ich połączyć`)
  for (const [table, col] of [
    ['costing_purchase_links', 'material_id'],
    ['costing_kit_items', 'material_id'],
  ] as const) {
    const { error: ue } = await supabase
      .from(table)
      .update({ [col]: toId })
      .eq(col, fromId)
    if (ue) throw new Error(ue.message)
  }
  const { error: de } = await supabase.from('costing_materials').delete().eq('id', fromId)
  if (de) throw new Error(de.message)
  // cena z faktur dla materiału docelowego (jako propozycja do zatwierdzenia)
  await supabase.from('costing_materials').update({ last_purchase_ref: null }).eq('id', toId).is('pending_price', null)
  await syncPurchaseMaterials(companyId)
}

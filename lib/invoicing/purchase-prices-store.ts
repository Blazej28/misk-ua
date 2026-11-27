import { createServiceRoleClient } from '@/lib/supabase/server'
import { parseFaXml } from '@/lib/ksef/fa-xml'
import { loadCostingSettings } from './costing-store'
import { recomputeKitProducts } from './materials-store'
import { isMaterialLine, lineUnitNet, linkRuleFor, materialCategory, materialName, parsePackage, purchaseKey } from './purchase-materials'

export const purchasesMissing = (m: string) =>
  /costing_material_purchases|costing_purchase_scans|purchase_key/.test(m) && /does not exist|schema cache|Could not find/i.test(m)
export const PURCHASES_SQL_HINT = 'Uruchom w Supabase skrypt scripts/079-ceny-materialow-z-faktur.sql'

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
}

export async function purchaseCoverage(companyId: string): Promise<PurchaseCoverage> {
  const supabase = createServiceRoleClient()
  const base = () => supabase.from('ksef_imported_invoices').select('id', { count: 'exact', head: true }).eq('company_id', companyId).eq('subject_type', 'Subject2')
  const [all, xml, scans, lines, mats] = await Promise.all([
    base(),
    base().not('xml_content', 'is', null),
    supabase.from('costing_purchase_scans').select('ksef_invoice_id', { count: 'exact', head: true }).eq('company_id', companyId),
    supabase.from('costing_material_purchases').select('id', { count: 'exact', head: true }).eq('company_id', companyId),
    supabase.from('costing_materials').select('id', { count: 'exact', head: true }).eq('company_id', companyId).not('purchase_key', 'is', null),
  ])
  for (const r of [all, xml, scans, lines, mats]) if (r.error) throw new Error(r.error.message)
  return { invoices: all.count ?? 0, withXml: xml.count ?? 0, scanned: scans.count ?? 0, lines: lines.count ?? 0, materials: mats.count ?? 0 }
}

const pl = (n: number) => n.toLocaleString('pl-PL', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const r4 = (x: number) => Math.round(x * 10000) / 10000

/**
 * Przegląda faktury zakupowe z treścią XML, których jeszcze nie przejrzano (po `limit` naraz),
 * zapisuje pozycje z materiałami i aktualizuje ceny materiałów (propozycje na czerwono).
 */
export async function scanPurchaseInvoices(companyId: string, limit = 150): Promise<{ scanned: number; lines: number; created: number; updated: number; remaining: number }> {
  const supabase = createServiceRoleClient()
  const { data: done, error: de } = await supabase.from('costing_purchase_scans').select('ksef_invoice_id').eq('company_id', companyId)
  if (de) throw new Error(de.message)
  const doneIds = new Set((done ?? []).map(d => d.ksef_invoice_id as string))

  const { data: ids, error: ie } = await supabase
    .from('ksef_imported_invoices')
    .select('id')
    .eq('company_id', companyId)
    .eq('subject_type', 'Subject2')
    .not('xml_content', 'is', null)
    .order('issue_date', { ascending: true })
    .limit(10000)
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
        if (!/^KOR/.test(fa.kind ?? '') && (fa.currency || 'PLN') === 'PLN') {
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
      const { error: pe } = await supabase.from('costing_material_purchases').upsert(purchases, { onConflict: 'ksef_invoice_id,line_no' })
      if (pe) throw new Error(pe.message)
    }
    if (scans.length) {
      const { error: se } = await supabase.from('costing_purchase_scans').upsert(scans, { onConflict: 'ksef_invoice_id' })
      if (se) throw new Error(se.message)
    }
  }

  const res = touched.size ? await syncPurchaseMaterials(companyId, touched) : { created: 0, updated: 0 }
  return { scanned: batch.length, lines, ...res, remaining: todo.length - batch.length }
}

interface PurchaseRow {
  ksef_invoice_id: string
  invoice_number: string | null
  seller_name: string | null
  issue_date: string | null
  line_name: string
  purchase_key: string
  unit_net: number
  package_qty: number
  package_unit: string
}

/** Notatka materiału z faktury: ostatni zakup, liczba zakupów, rozpiętość cen, odnośnik do faktury. */
export function purchaseNote(rows: PurchaseRow[]): string {
  const last = rows[rows.length - 1]
  const prices = rows.map(r => Number(r.unit_net))
  const min = Math.min(...prices)
  const max = Math.max(...prices)
  const parts = [
    `Z faktury ${last.invoice_number ?? ''} (${last.seller_name ?? 'dostawca'}, ${last.issue_date ?? ''}): „${last.line_name}”, ${pl(Number(last.unit_net))} zł netto`,
    rows.length > 1 ? `zakupów: ${rows.length}, ceny ${pl(min)}–${pl(max)} zł` : '',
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

/** Ostatni zakup każdego produktu (do odnośnika „faktura” przy materiale). */
export async function purchaseSummaries(companyId: string): Promise<Record<string, PurchaseSummary>> {
  const supabase = createServiceRoleClient()
  const { data, error } = await supabase
    .from('costing_material_purchases')
    .select('ksef_invoice_id, invoice_number, seller_name, issue_date, line_name, purchase_key, unit_net')
    .eq('company_id', companyId)
    .order('issue_date', { ascending: true })
    .order('created_at', { ascending: true })
    .limit(20000)
  if (error) throw new Error(error.message)
  const out: Record<string, PurchaseSummary> = {}
  for (const r of data ?? []) {
    const p = Number(r.unit_net)
    const prev = out[r.purchase_key as string]
    out[r.purchase_key as string] = {
      invoice_id: r.ksef_invoice_id as string,
      invoice_number: r.invoice_number as string | null,
      seller_name: r.seller_name as string | null,
      issue_date: r.issue_date as string | null,
      line_name: r.line_name as string,
      unit_net: p,
      count: (prev?.count ?? 0) + 1,
      min: Math.min(prev?.min ?? p, p),
      max: Math.max(prev?.max ?? p, p),
    }
  }
  return out
}

/**
 * Ceny materiałów z zapisanych zakupów: ten sam produkt = jeden materiał, cena = ostatni zakup.
 * onlyKeys: tylko produkty z nowo przejrzanych faktur (ręcznie poprawionej ceny nie nadpisujemy bez nowego zakupu).
 */
export async function syncPurchaseMaterials(companyId: string, onlyKeys?: Set<string>): Promise<{ created: number; updated: number }> {
  const supabase = createServiceRoleClient()
  const [{ data: rows, error }, { data: mats, error: me }] = await Promise.all([
    supabase
      .from('costing_material_purchases')
      .select('ksef_invoice_id, invoice_number, seller_name, issue_date, line_name, purchase_key, unit_net, package_qty, package_unit')
      .eq('company_id', companyId)
      .order('issue_date', { ascending: true })
      .order('created_at', { ascending: true })
      .limit(20000),
    supabase.from('costing_materials').select('id, name, purchase_key, price_net, package_qty, unit, proposal, source').eq('company_id', companyId),
  ])
  if (error) throw new Error(error.message)
  if (me) throw new Error(me.message)
  const groups = new Map<string, PurchaseRow[]>()
  for (const r of (rows ?? []) as PurchaseRow[]) {
    const g = groups.get(r.purchase_key) ?? []
    g.push(r)
    groups.set(r.purchase_key, g)
  }
  const materials = mats ?? []
  const byKey = new Map(materials.filter(m => m.purchase_key).map(m => [m.purchase_key as string, m]))
  const byName = new Map(materials.map(m => [String(m.name), m]))
  let created = 0
  let updated = 0
  let changedPrices = false

  for (const [key, g] of groups) {
    if (onlyKeys && !onlyKeys.has(key)) continue
    const last = g[g.length - 1]
    const price = Math.round(Number(last.unit_net) * 100) / 100
    const pkgQty = Number(last.package_qty) || 1
    const note = purchaseNote(g)
    let mat = byKey.get(key)
    let rename: string | undefined
    if (!mat) {
      const rule = linkRuleFor(last.line_name)
      const linked = rule ? byName.get(rule.material) ?? (rule.rename ? byName.get(rule.rename) : undefined) : undefined
      // materiał podpinamy tylko raz (pierwszy pasujący produkt z faktury)
      // …i tylko gdy jednostka się zgadza (inaczej zużycia w zestawach przestałyby pasować)
      if (linked && !linked.purchase_key && linked.unit === last.package_unit) {
        mat = linked
        rename = rule?.rename
      }
    }
    if (mat) {
      const same = Number(mat.price_net) === price && Number(mat.package_qty) === pkgQty && mat.unit === last.package_unit && mat.purchase_key === key && !rename
      // ceny zatwierdzonej przez użytkownika nie ruszamy, dopóki z faktury nie przyjdzie nowa
      const { error: ue } = await supabase
        .from('costing_materials')
        .update({
          purchase_key: key,
          price_net: price,
          package_qty: pkgQty,
          unit: last.package_unit,
          note,
          ...(same ? {} : { proposal: true }),
          ...(rename ? { name: rename } : {}),
          updated_at: new Date().toISOString(),
        })
        .eq('id', mat.id)
      if (ue) throw new Error(ue.message)
      mat.purchase_key = key
      byKey.set(key, mat)
      if (!same) {
        updated++
        changedPrices = true
      }
      continue
    }
    const { error: ce } = await supabase.from('costing_materials').insert({
      company_id: companyId,
      name: materialName(last.line_name),
      brand: null,
      package_qty: pkgQty,
      unit: last.package_unit,
      price_net: price,
      category: materialCategory(last.line_name),
      source: 'faktura',
      proposal: true,
      note,
      sort: 900,
      purchase_key: key,
    })
    if (ce) throw new Error(ce.message)
    created++
  }
  if (changedPrices) {
    const settings = await loadCostingSettings(companyId)
    if (settings) await recomputeKitProducts(companyId, settings)
  }
  return { created, updated }
}

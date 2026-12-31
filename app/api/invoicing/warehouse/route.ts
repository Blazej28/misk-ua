import { NextRequest, NextResponse } from 'next/server'
import { guardCompany, dbError } from '@/lib/invoicing/api-guard'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { loadCostingSettings } from '@/lib/invoicing/costing-store'
import { materialCategory, parsePackage } from '@/lib/invoicing/purchase-materials'
import {
  WAREHOUSE_SQL_HINT,
  WAREHOUSE_083_HINT,
  hasWarehouse083,
  deleteManualMove,
  issueItem,
  mergeItems,
  loadWarehouse,
  scanWarehouseInvoices,
  setCountedStock,
  updateItem,
  warehouseCoverage,
  warehouseMissing,
} from '@/lib/warehouse/store'
import { syncProjectIssues } from '@/lib/warehouse/project-issues'
import { setItemsCategory } from '@/lib/warehouse/categories'
import { loadExpiring, loadLosses, setMoveExpiry } from '@/lib/warehouse/losses'
import { isLossReason } from '@/lib/warehouse/losses-core'
import { safeErrorText } from '@/lib/security/safe-error'

export const dynamic = 'force-dynamic'
export const maxDuration = 300

/** GET /api/invoicing/warehouse?company_id=… — pozycje magazynu ze stanami i cenami, pokrycie faktur. */
export async function GET(request: NextRequest) {
  const companyId = request.nextUrl.searchParams.get('company_id')
  const g = await guardCompany(companyId, undefined, 'invoices', 'warehouse')
  if (g.error) return g.error
  // ?view=losses&from&to – zwroty i straty; ?view=expiring&days – kończące się terminy ważności
  const view = request.nextUrl.searchParams.get('view')
  if (view === 'losses' || view === 'expiring') {
    try {
      if (view === 'expiring') {
        const days = Math.min(365, Math.max(0, Number(request.nextUrl.searchParams.get('days') ?? 30) || 30))
        return NextResponse.json(await loadExpiring(companyId!, days))
      }
      const from = request.nextUrl.searchParams.get('from') ?? ''
      const to = request.nextUrl.searchParams.get('to') ?? ''
      if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to))
        return NextResponse.json({ error: 'Zły okres' }, { status: 400 })
      return NextResponse.json(await loadLosses(companyId!, from, to))
    } catch (e) {
      return dbError((e as Error).message)
    }
  }
  try {
    const [items, coverage, costing, v083] = await Promise.all([
      loadWarehouse(companyId!),
      warehouseCoverage(companyId!),
      loadCostingSettings(companyId!).catch(() => null),
      hasWarehouse083(),
    ])
    return NextResponse.json({
      enabled: true,
      items,
      coverage,
      costing: !!costing,
      projects: v083,
      setup083: v083 ? null : WAREHOUSE_083_HINT,
    })
  } catch (e) {
    const m = (e as Error).message
    return warehouseMissing(m)
      ? NextResponse.json({ enabled: false, setup: WAREHOUSE_SQL_HINT, items: [] })
      : dbError(m)
  }
}

/**
 * POST /api/invoicing/warehouse
 * action: scan (nowe faktury) | issue (wydanie; loss_reason = zwrot do dostawcy / uszkodzony / przeterminowany / inna strata) | expiry (termin ważności dostawy) | merge (from_id → to_id: ten sam produkt inaczej opisany) | count (inwentaryzacja) | undo (cofnięcie ręcznego ruchu)
 *         | update (nazwa, kategoria, stan min., ukrycie) | set_category (item_ids → category) | to_costing (pozycja jako materiał do ofert)
 */
export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const companyId = typeof body.company_id === 'string' ? body.company_id : null
  const g = await guardCompany(companyId, 'invoices', undefined, 'warehouse', true)
  if (g.error) return g.error
  const str = (v: unknown) => (typeof v === 'string' ? v : null)
  const n = (v: unknown) =>
    Number(
      String(v ?? '')
        .replace(/\s/g, '')
        .replace(',', '.'),
    )
  const bad = (m: string) => NextResponse.json({ error: safeErrorText(m) }, { status: 400 })
  try {
    switch (body.action) {
      case 'issue':
        await issueItem(companyId!, g.user.id, {
          item_id: str(body.item_id) ?? '',
          qty: n(body.qty),
          date: str(body.date),
          target: str(body.target),
          note: str(body.note),
          project_id: str(body.project_id) || null,
          loss_reason: isLossReason(body.loss_reason) ? body.loss_reason : null,
        })
        return NextResponse.json({ ok: true })
      case 'expiry':
        await setMoveExpiry(companyId!, str(body.move_id) ?? '', str(body.expiry_date) || null)
        return NextResponse.json({ ok: true })
      case 'count':
        return NextResponse.json({
          delta: await setCountedStock(companyId!, g.user.id, {
            item_id: str(body.item_id) ?? '',
            counted: n(body.counted),
            note: str(body.note),
          }),
        })
      case 'undo':
        await deleteManualMove(companyId!, str(body.move_id) ?? '')
        return NextResponse.json({ ok: true })
      case 'merge':
        await mergeItems(companyId!, g.user.id, str(body.from_id) ?? '', str(body.to_id) ?? '')
        return NextResponse.json({ ok: true })
      case 'update':
        await updateItem(companyId!, str(body.item_id) ?? '', body)
        return NextResponse.json({ ok: true })
      case 'set_category':
        return NextResponse.json({ moved: await setItemsCategory(companyId!, g.user.id, body.item_ids, body.category) })
      case 'to_costing': {
        if (!(await loadCostingSettings(companyId!))) return bad('Kalkulacja cen nie jest włączona w tej firmie')
        const supabase = createServiceRoleClient()
        const { data: it } = await supabase
          .from('warehouse_items')
          .select('id, item_key, name, unit, last_price')
          .eq('id', str(body.item_id) ?? '')
          .eq('company_id', companyId!)
          .maybeSingle()
        if (!it) return bad('Nie znaleziono pozycji magazynu')
        const unitMap: Record<string, string> = { 'm²': 'm2', mb: 'mb', kg: 'kg', l: 'l' }
        const pkg = parsePackage(it.name as string, unitMap[it.unit as string] ?? null)
        const { data: mat, error } = await supabase
          .from('costing_materials')
          .insert({
            company_id: companyId,
            name: it.name,
            package_qty: pkg.qty,
            unit: pkg.unit,
            price_net: Math.round(Number(it.last_price ?? 0) * 100) / 100,
            category: materialCategory(it.name as string),
            source: 'faktura',
            proposal: true,
            note: 'Dodane z Magazynu (cena z ostatniej faktury)',
            sort: 900,
            purchase_key: it.item_key,
          })
          .select('id')
          .single()
        if (error) throw new Error(error.message)
        const { error: le } = await supabase
          .from('costing_purchase_links')
          .upsert(
            { company_id: companyId, purchase_key: it.item_key, material_id: mat.id },
            { onConflict: 'company_id,purchase_key' },
          )
        if (le) throw new Error(le.message)
        return NextResponse.json({ material_id: mat.id })
      }
      default: {
        const result = await scanWarehouseInvoices(companyId!)
        // wydania na budowy z przypisań faktur (cała faktura albo pozycje faktury rozbitej)
        const issues = await syncProjectIssues(companyId!)
        return NextResponse.json({ ...result, issues, coverage: await warehouseCoverage(companyId!) })
      }
    }
  } catch (e) {
    const m = (e as Error).message
    if (warehouseMissing(m)) return NextResponse.json({ error: WAREHOUSE_SQL_HINT }, { status: 500 })
    if (/warehouse_item_aliases/.test(m))
      return NextResponse.json({ error: 'Uruchom w Supabase skrypt scripts/085-magazyn-aliasy.sql' }, { status: 500 })
    if (/Podaj|Nie znaleziono/.test(m)) return bad(m)
    return dbError(m)
  }
}

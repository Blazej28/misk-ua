import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { requireCompanyAccess, jsonError } from '@/lib/auth/company-access'
import { isMissingTable } from '@/lib/db-missing'
import { SHOP_INVOICE_ACCESS } from '@/lib/ecommerce/access'
import { createServiceRoleClient } from '@/lib/supabase/server'
import {
  fifoReport,
  listUnmatched,
  pairSaleName,
  SALES_FIFO_HINT,
  scanSales,
  skipSaleLine,
} from '@/lib/warehouse/sales-out'
import { safeErrorText } from '@/lib/security/safe-error'
import { allRows } from '@/lib/supabase/fetch-all'

export const dynamic = 'force-dynamic'
export const maxDuration = 300

const isDate = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v)
function fail(e: unknown) {
  const err = e as { code?: string; message?: string }
  const missing = isMissingTable(err) || /sale_ref|warehouse_sale_scans/.test(safeErrorText(err.message) ?? '')
  return jsonError(missing ? 503 : 500, missing ? SALES_FIFO_HINT : safeErrorText(err.message ?? 'Помилка'))
}

/** GET /api/invoicing/warehouse/fifo?companyId=&from=&to= — koszt sprzedaży (FIFO), wartość magazynu, nierozpoznane pozycje. */
export async function GET(request: NextRequest) {
  const sp = request.nextUrl.searchParams
  const companyId = sp.get('companyId')
  const g = await requireCompanyAccess(companyId, SHOP_INVOICE_ACCESS)
  if (g.error) return g.error
  const from = sp.get('from')
  const to = sp.get('to')
  if (!isDate(from) || !isDate(to) || from > to) return jsonError(400, 'Виберіть правильний період (від – до)')
  try {
    const [report, unmatched, items] = await Promise.all([
      fifoReport(companyId!, from, to),
      listUnmatched(companyId!),
      allRows(
        createServiceRoleClient()
          .from('warehouse_items')
          .select('id, name, unit')
          .eq('company_id', companyId!)
          .eq('hidden', false)
          .order('name'),
      ),
    ])
    return NextResponse.json(
      { report, unmatched, items: items.data ?? [] },
      { headers: { 'Cache-Control': 'no-store' } },
    )
  } catch (e) {
    return fail(e)
  }
}

/**
 * POST /api/invoicing/warehouse/fifo — { companyId, action }
 *   'scan' { since } – zdejmij ze stanu sprzedaż z faktur (partiami),
 *   'pair' { key, sku?, itemId, name } – „to jest ten towar” (zapamiętuje nazwę),
 *   'skip' { saleRef, lineNo } – „to nie jest towar z magazynu”.
 */
export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const companyId = typeof body.companyId === 'string' ? body.companyId : null
  const g = await requireCompanyAccess(companyId, { ...SHOP_INVOICE_ACCESS, write: true })
  if (g.error) return g.error
  try {
    if (body.action === 'scan') {
      const since = isDate(body.since) ? body.since : `${new Date().getFullYear()}-01-01`
      return NextResponse.json(await scanSales(companyId!, since))
    }
    if (body.action === 'pair') {
      if (typeof body.key !== 'string' || typeof body.itemId !== 'string') return jsonError(400, 'Виберіть товар')
      const n = await pairSaleName(
        companyId!,
        g.access.user.id,
        body.key,
        typeof body.sku === 'string' ? body.sku : null,
        body.itemId,
        typeof body.name === 'string' ? body.name : '',
      )
      return NextResponse.json({ ok: true, moves: n })
    }
    if (body.action === 'skip') {
      if (typeof body.saleRef !== 'string' || typeof body.lineNo !== 'number') return jsonError(400, 'Немає позиції')
      await skipSaleLine(companyId!, body.saleRef, body.lineNo)
      return NextResponse.json({ ok: true })
    }
    return jsonError(400, 'Невідома дія')
  } catch (e) {
    return fail(e)
  }
}

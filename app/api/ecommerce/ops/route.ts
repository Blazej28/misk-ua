import { apiError } from '@/lib/http/api-errors'
import { safeErrorText } from '@/lib/security/safe-error'
import { NextRequest, NextResponse } from 'next/server'
import { requireCompanyAccess, jsonError } from '@/lib/auth/company-access'
import type { Cell } from '@/lib/import/tabular'
import { SHOP_ACCESS } from '@/lib/ecommerce/access'
import { parseOperatorCsv, type CsvProvider } from '@/lib/ecommerce/csv-ops'
import { insertOps, listOps, postProcess, setOpIgnored, unmatchOp } from '@/lib/ecommerce/server'
import { SHOP_COUNTRY } from '@/lib/ecommerce/texts'
import { isDate, shopFail } from '../_shared'

export const dynamic = 'force-dynamic'
export const maxDuration = 120

/** GET /api/ecommerce/ops?companyId=&from=&to= — operacje operatorów (wpłaty, zwroty, opłaty, wypłaty). */
export async function GET(request: NextRequest) {
  const sp = request.nextUrl.searchParams
  const companyId = sp.get('companyId')
  const g = await requireCompanyAccess(companyId, SHOP_ACCESS)
  if (g.error) return g.error
  const from = sp.get('from')
  const to = sp.get('to')
  if (!isDate(from) || !isDate(to) || from > to) return jsonError(400, 'Виберіть правильний період (від – до)')
  try {
    return NextResponse.json({ ops: await listOps(companyId!, from, to) }, { headers: { 'Cache-Control': 'no-store' } })
  } catch (e) {
    return shopFail(e)
  }
}

/**
 * POST /api/ecommerce/ops — { companyId, action }
 *   'upload' { provider, fileName, rows: Cell[][] } – raport operatora z pliku,
 *   'ignore' / 'unignore' / 'unmatch' { id }.
 */
export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const companyId = typeof body.companyId === 'string' ? body.companyId : null
  const g = await requireCompanyAccess(companyId, { ...SHOP_ACCESS, write: true })
  if (g.error) return g.error
  try {
    if (body.action === 'upload') {
      const provider = body.provider as CsvProvider
      if (!(SHOP_COUNTRY.fileProviders as readonly string[]).includes(provider))
        return jsonError(400, 'Виберіть оператора')
      if (!Array.isArray(body.rows) || body.rows.length > 100_000) return jsonError(400, 'Файл порожній або завеликий')
      const rows = (body.rows as unknown[])
        .filter(Array.isArray)
        .map(r =>
          (r as unknown[])
            .slice(0, 80)
            .map(c => (c === null || ['string', 'number', 'boolean'].includes(typeof c) ? c : String(c)) as Cell),
        )
      let parsed
      try {
        parsed = parseOperatorCsv(provider, rows)
      } catch (e) {
        return jsonError(400, safeErrorText((e as Error).message))
      }
      if (!parsed.ops.length) return jsonError(400, 'У файлі немає завершених операцій')
      const inserted = await insertOps(companyId!, null, parsed.ops)
      const linked = await postProcess(companyId!, g.access.user.id)
      return NextResponse.json({
        inFile: parsed.ops.length,
        inserted,
        duplicates: parsed.ops.length - inserted,
        skippedRows: parsed.skipped,
        linked,
      })
    }
    if (typeof body.id !== 'string') return jsonError(400, 'Немає операції')
    if (body.action === 'ignore' || body.action === 'unignore')
      await setOpIgnored(companyId!, body.id, body.action === 'ignore')
    else if (body.action === 'unmatch') await unmatchOp(companyId!, body.id)
    else return jsonError(400, 'Невідома дія')
    return NextResponse.json({ ok: true })
  } catch (e) {
    return shopFail(e)
  }
}

import { safeErrorText } from '@/lib/security/safe-error'
import { NextRequest, NextResponse } from 'next/server'
import { guardCompany, dbError } from '@/lib/invoicing/api-guard'
import { closeStocktake, deleteStocktake, loadStocktake, saveCounts } from '@/lib/warehouse/stocktake'

export const dynamic = 'force-dynamic'
export const maxDuration = 120

const fail = (e: unknown) => {
  const m = (e as Error).message
  return /Podaj|Nie znaleziono/.test(m) ? NextResponse.json({ error: safeErrorText(m) }, { status: 400 }) : dbError(m)
}

/** GET — remanent z arkuszem pozycji. */
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const companyId = request.nextUrl.searchParams.get('company_id')
  const g = await guardCompany(companyId, undefined, 'invoices', 'warehouse')
  if (g.error) return g.error
  try {
    return NextResponse.json(await loadStocktake(companyId!, id))
  } catch (e) {
    return fail(e)
  }
}

/**
 * POST { company_id, action }
 * action: save (counts: [{ line_id, counted }]) | close (uncounted_as_zero?) | delete
 */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const companyId = typeof body.company_id === 'string' ? body.company_id : null
  const g = await guardCompany(companyId, 'invoices', undefined, 'warehouse', true)
  if (g.error) return g.error
  try {
    switch (body.action) {
      case 'close':
        return NextResponse.json(await closeStocktake(companyId!, g.user.id, id, body.uncounted_as_zero === true))
      case 'delete':
        await deleteStocktake(companyId!, id)
        return NextResponse.json({ ok: true })
      default: {
        const counts = Array.isArray(body.counts)
          ? (body.counts as { line_id: string; counted: unknown }[]).filter(c => c && typeof c.line_id === 'string')
          : []
        return NextResponse.json({ saved: await saveCounts(companyId!, id, counts) })
      }
    }
  } catch (e) {
    return fail(e)
  }
}

import { NextRequest, NextResponse } from 'next/server'
import { guardModule, moduleResult } from '@/lib/modules/guard'
import { isDate } from '@/lib/vehicle-history/core'
import { readBody } from '@/lib/vehicle-history/api'
import { addSale, listSales } from '@/lib/recipes/server'

export const dynamic = 'force-dynamic'

/** GET ?company_id=&od=&do= — zapisana sprzedaż dań. */
export async function GET(request: NextRequest) {
  const sp = request.nextUrl.searchParams
  const companyId = sp.get('company_id')
  const g = await guardModule('recipes', companyId)
  if (g.error) return g.error
  const [from, to] = [sp.get('od'), sp.get('do')]
  if (!isDate(from) || !isDate(to)) return NextResponse.json({ error: 'Podaj okres.' }, { status: 400 })
  return moduleResult('recipes', await listSales(companyId!, from, to))
}

/** POST { sale_date, lines: [{ recipe_id, portions }], request_key } — sprzedaż dnia, składniki schodzą z magazynu. */
export async function POST(request: NextRequest) {
  const b = await readBody(request)
  const companyId = typeof b.company_id === 'string' ? b.company_id : null
  const g = await guardModule('recipes', companyId, true)
  return g.error ?? moduleResult('recipes', await addSale(companyId!, b, g.userId), 201)
}

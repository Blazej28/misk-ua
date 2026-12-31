import { NextRequest, NextResponse } from 'next/server'
import { errorJson, guardCompanyTires, readBody } from '@/lib/przechowalnia/api'
import { db, listLocations } from '@/lib/przechowalnia/server'
import { expandLocations, num } from '@/lib/przechowalnia/core'
import { T } from '@/lib/przechowalnia/texts'
import { safeErrorText } from '@/lib/security/safe-error'

export const dynamic = 'force-dynamic'

export async function GET(request: NextRequest) {
  const companyId = request.nextUrl.searchParams.get('company_id')
  const g = await guardCompanyTires(companyId)
  if (g.error) return g.error
  try {
    return NextResponse.json({ locations: await listLocations(companyId!) })
  } catch (e) {
    return errorJson((e as Error).message, 500)
  }
}

/** POST {sector, rack_from, rack_to, shelf_from, shelf_to, capacity} — miejsca hurtowo (istniejące są pomijane). */
export async function POST(request: NextRequest) {
  const body = await readBody(request)
  const companyId = typeof body.company_id === 'string' ? body.company_id : null
  const g = await guardCompanyTires(companyId, true)
  if (g.error) return g.error
  const list = expandLocations(
    String(body.sector ?? ''),
    [num(body.rack_from) ?? 1, num(body.rack_to) ?? 1],
    [num(body.shelf_from) ?? 1, num(body.shelf_to) ?? 1],
  )
  if (!list.length) return errorJson(T.warehouse.sector)
  const capacity = Math.min(100, Math.max(1, Math.round(num(body.capacity) ?? 1)))
  const { data, error } = await db()
    .from('tire_locations')
    .upsert(
      list.map(l => ({ ...l, company_id: companyId, capacity })),
      { onConflict: 'company_id,sector,rack,shelf', ignoreDuplicates: true },
    )
    .select('id')
  if (error) return errorJson(error.message)
  return NextResponse.json({ added: data?.length ?? 0 })
}

import { NextRequest, NextResponse } from 'next/server'
import { guardModule, moduleResult } from '@/lib/modules/guard'
import { isDate } from '@/lib/vehicle-history/core'
import { overview } from '@/lib/fuel-cards/server'

export const dynamic = 'force-dynamic'

/** GET ?company_id=&od=&do= — karty, auta i transakcje z okresu. */
export async function GET(request: NextRequest) {
  const sp = request.nextUrl.searchParams
  const companyId = sp.get('company_id')
  const g = await guardModule('fuel_cards', companyId, false, 'fleet')
  if (g.error) return g.error
  const [from, to] = [sp.get('od'), sp.get('do')]
  if (!isDate(from) || !isDate(to)) return NextResponse.json({ error: 'Podaj okres.' }, { status: 400 })
  return moduleResult('fuel_cards', await overview(companyId!, from, to))
}

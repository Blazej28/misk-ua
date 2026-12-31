import { NextRequest, NextResponse } from 'next/server'
import { guardModule, moduleResult } from '@/lib/modules/guard'
import { isMonth } from '@/lib/premises-rental/core'
import { overview } from '@/lib/premises-rental/server'

export const dynamic = 'force-dynamic'

/** GET ?company_id=&miesiac=RRRR-MM — lokale, umowy i rozliczenia. */
export async function GET(request: NextRequest) {
  const sp = request.nextUrl.searchParams
  const companyId = sp.get('company_id')
  const g = await guardModule('rentals', companyId)
  if (g.error) return g.error
  const month = sp.get('miesiac')
  if (!isMonth(month)) return NextResponse.json({ error: 'Podaj miesiąc.' }, { status: 400 })
  return moduleResult('rentals', await overview(companyId!, month))
}

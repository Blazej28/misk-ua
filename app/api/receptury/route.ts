import { NextRequest } from 'next/server'
import { guardModule, moduleResult } from '@/lib/modules/guard'
import { readBody } from '@/lib/vehicle-history/api'
import { overview, saveRecipe } from '@/lib/recipes/server'

export const dynamic = 'force-dynamic'

/** GET ?company_id= — receptury i towary z magazynu z cenami. */
export async function GET(request: NextRequest) {
  const companyId = request.nextUrl.searchParams.get('company_id')
  const g = await guardModule('recipes', companyId)
  return g.error ?? moduleResult('recipes', await overview(companyId!))
}

/** POST — nowa receptura. */
export async function POST(request: NextRequest) {
  const b = await readBody(request)
  const companyId = typeof b.company_id === 'string' ? b.company_id : null
  const g = await guardModule('recipes', companyId, true)
  return g.error ?? moduleResult('recipes', await saveRecipe(companyId!, b, g.userId), 201)
}

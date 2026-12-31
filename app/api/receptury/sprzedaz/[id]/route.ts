import { NextRequest } from 'next/server'
import { guardModuleRow, moduleResult } from '@/lib/modules/guard'
import { deleteSale } from '@/lib/recipes/server'

export const dynamic = 'force-dynamic'

/** DELETE — cofnięcie sprzedaży dnia, składniki wracają na stan. */
export async function DELETE(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const g = await guardModuleRow('recipes', 'recipe_sales', id, true)
  return g.error ?? moduleResult('recipes', await deleteSale(g.companyId, id))
}

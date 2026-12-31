import { NextRequest } from 'next/server'
import { guardModuleRow, moduleResult } from '@/lib/modules/guard'
import { readBody } from '@/lib/vehicle-history/api'
import { deleteRecipe, saveRecipe } from '@/lib/recipes/server'

export const dynamic = 'force-dynamic'
type Ctx = { params: Promise<{ id: string }> }

export async function PATCH(request: NextRequest, { params }: Ctx) {
  const { id } = await params
  const g = await guardModuleRow('recipes', 'recipes', id, true)
  return g.error ?? moduleResult('recipes', await saveRecipe(g.companyId, await readBody(request), g.userId, id))
}

export async function DELETE(_request: NextRequest, { params }: Ctx) {
  const { id } = await params
  const g = await guardModuleRow('recipes', 'recipes', id, true)
  return g.error ?? moduleResult('recipes', await deleteRecipe(g.companyId, id))
}

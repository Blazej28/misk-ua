import { NextRequest, NextResponse } from 'next/server'
import { guardCompany } from '@/lib/invoicing/api-guard'
import { classifyProductDepartments } from '@/lib/invoicing/product-departments-server'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

/** POST /api/invoicing/product-departments/classify — AI dobiera dział pozycjom cennika bez działu. */
export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const companyId = body.company_id as string | undefined
  const g = await guardCompany(companyId, 'invoices', undefined, undefined, true)
  if (g.error) return g.error
  const r = await classifyProductDepartments(companyId!, { userId: g.user.id })
  return NextResponse.json(r)
}

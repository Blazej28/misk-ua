import { NextRequest, NextResponse } from 'next/server'
import { errorJson, guardCompanyTires, notFound, readBody, rowCompany } from '@/lib/przechowalnia/api'
import { updateCharge } from '@/lib/przechowalnia/server'

export const dynamic = 'force-dynamic'

/** PATCH {status: paid|unpaid|cancelled, payment_method?, due_date?, amount?, description?} */
export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const companyId = await rowCompany('tire_charges', id)
  if (!companyId) return notFound()
  const g = await guardCompanyTires(companyId, true)
  if (g.error) return g.error
  const r = await updateCharge(companyId, id, await readBody(request), g.actor)
  return 'error' in r ? errorJson(r.error) : NextResponse.json(r)
}

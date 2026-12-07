import { NextRequest, NextResponse } from 'next/server'
import { errorJson, guardCompanyTires, notFound, readBody, rowCompany } from '@/lib/przechowalnia/api'
import { getCustomerCard, updateCustomer } from '@/lib/przechowalnia/server'

export const dynamic = 'force-dynamic'
type Ctx = { params: Promise<{ id: string }> }

/** GET — kartoteka klienta: dane, pojazdy, komplety, opłaty, wizyty, historia. */
export async function GET(_r: NextRequest, { params }: Ctx) {
  const { id } = await params
  const companyId = await rowCompany('tire_customers', id)
  if (!companyId) return notFound()
  const g = await guardCompanyTires(companyId)
  if (g.error) return g.error
  const card = await getCustomerCard(companyId, id)
  return card ? NextResponse.json(card) : notFound()
}

/** PATCH — zmiana danych klienta (także archiwizacja: archived: true). */
export async function PATCH(request: NextRequest, { params }: Ctx) {
  const { id } = await params
  const companyId = await rowCompany('tire_customers', id)
  if (!companyId) return notFound()
  const g = await guardCompanyTires(companyId, true)
  if (g.error) return g.error
  const r = await updateCustomer(companyId, id, await readBody(request))
  return 'error' in r ? errorJson(r.error) : NextResponse.json(r)
}

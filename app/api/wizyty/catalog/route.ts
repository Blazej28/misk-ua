import { NextRequest, NextResponse } from 'next/server'
import { errorJson, guardCompanyBookings, readBody } from '@/lib/bookings/api'
import { deleteCatalogItem, saveResource, saveService } from '@/lib/bookings/server'
import { isUuid } from '@/lib/bookings/core'

export const dynamic = 'force-dynamic'

/** POST {company_id, type: 'service'|'resource', id?, ...pola} — dodanie albo zmiana usługi / zasobu. */
export async function POST(request: NextRequest) {
  const body = await readBody(request)
  const companyId = typeof body.company_id === 'string' ? body.company_id : null
  const g = await guardCompanyBookings(companyId, true)
  if (g.error) return g.error
  const r = body.type === 'resource' ? await saveResource(companyId!, body) : await saveService(companyId!, body)
  return 'error' in r ? errorJson(r.error) : NextResponse.json(r)
}

/** DELETE ?company_id&type&id — usuwa (albo ukrywa, gdy są przyszłe wizyty). */
export async function DELETE(request: NextRequest) {
  const sp = request.nextUrl.searchParams
  const companyId = sp.get('company_id')
  const g = await guardCompanyBookings(companyId, true)
  if (g.error) return g.error
  const id = sp.get('id')
  if (!isUuid(id)) return errorJson('id')
  const r = await deleteCatalogItem(companyId!, sp.get('type') === 'resource' ? 'resource' : 'service', id)
  return 'error' in r ? errorJson(r.error) : NextResponse.json(r)
}

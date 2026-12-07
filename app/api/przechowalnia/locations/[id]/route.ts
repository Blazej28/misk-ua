import { NextRequest, NextResponse } from 'next/server'
import { errorJson, guardCompanyTires, notFound, readBody, rowCompany } from '@/lib/przechowalnia/api'
import { db, deleteLocation } from '@/lib/przechowalnia/server'
import { num } from '@/lib/przechowalnia/core'

export const dynamic = 'force-dynamic'
type Ctx = { params: Promise<{ id: string }> }

/** PATCH {capacity?, active?} */
export async function PATCH(request: NextRequest, { params }: Ctx) {
  const { id } = await params
  const companyId = await rowCompany('tire_locations', id)
  if (!companyId) return notFound()
  const g = await guardCompanyTires(companyId, true)
  if (g.error) return g.error
  const body = await readBody(request)
  const patch: Record<string, unknown> = {}
  if ('capacity' in body) patch.capacity = Math.min(100, Math.max(1, Math.round(num(body.capacity) ?? 1)))
  if (typeof body.active === 'boolean') patch.active = body.active
  const { error } = await db().from('tire_locations').update(patch).eq('id', id).eq('company_id', companyId)
  return error ? errorJson(error.message) : NextResponse.json({ ok: true })
}

export async function DELETE(_r: NextRequest, { params }: Ctx) {
  const { id } = await params
  const companyId = await rowCompany('tire_locations', id)
  if (!companyId) return notFound()
  const g = await guardCompanyTires(companyId, true)
  if (g.error) return g.error
  const r = await deleteLocation(companyId, id)
  return 'error' in r ? errorJson(r.error) : NextResponse.json(r)
}

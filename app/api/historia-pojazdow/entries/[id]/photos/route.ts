import { NextRequest, NextResponse } from 'next/server'
import { errorJson, guardCompanyVehicleHistory, notFound, rowCompany } from '@/lib/vehicle-history/api'
import { isStage } from '@/lib/vehicle-history/core'
import { savePhoto } from '@/lib/vehicle-history/server'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

/** POST (multipart: „file” – do 10 plików, „stage” – before/after/damage/document/other) — zdjęcia i pliki wpisu. */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const companyId = await rowCompany('vehicle_history_entries', id)
  if (!companyId) return notFound()
  const g = await guardCompanyVehicleHistory(companyId, true)
  if (g.error) return g.error
  const form = await request.formData().catch(() => null)
  const stageRaw = form?.get('stage')
  const stage = isStage(stageRaw) ? stageRaw : 'other'
  const files = (form?.getAll('file') ?? []).filter(
    (f): f is File => typeof f === 'object' && f !== null && 'arrayBuffer' in f,
  )
  const ids: string[] = []
  for (const f of files.slice(0, 10)) {
    const r = await savePhoto(
      companyId,
      id,
      { bytes: new Uint8Array(await f.arrayBuffer()), mime: f.type },
      stage,
      g.actor,
    )
    if ('error' in r) return errorJson(r.error)
    ids.push(r.id)
  }
  return NextResponse.json({ ids })
}

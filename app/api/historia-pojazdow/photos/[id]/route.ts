import { NextRequest, NextResponse } from 'next/server'
import { guardCompanyVehicleHistory, notFound, readBody, result } from '@/lib/vehicle-history/api'
import { demoPhotoUrl, isStage } from '@/lib/vehicle-history/core'
import { deletePhoto, photoRow, readPhoto, setPhotoStage } from '@/lib/vehicle-history/server'

export const dynamic = 'force-dynamic'
type Ctx = { params: Promise<{ id: string }> }

/** GET — zdjęcie albo plik wpisu (tylko dla osób z dostępem do modułu; plik z prywatnego magazynu). */
export async function GET(request: NextRequest, { params }: Ctx) {
  const { id } = await params
  const row = await photoRow(id)
  if (!row) return notFound()
  const g = await guardCompanyVehicleHistory(row.company_id)
  if (g.error) return g.error
  // Firma demo: przykładowy obrazek z public/demo zamiast pliku z magazynu
  const demo = demoPhotoUrl(row.storage_path)
  if (demo) return NextResponse.redirect(new URL(demo, request.url))
  const buf = await readPhoto(row.storage_path)
  if (!buf) return notFound()
  return new NextResponse(buf, {
    headers: {
      'Content-Type': row.mime_type,
      'Cache-Control': 'private, max-age=3600',
      'X-Content-Type-Options': 'nosniff',
    },
  })
}

/** PATCH { stage } — zmiana oznaczenia zdjęcia (przed, po, uszkodzenia, faktura/rachunek, inne). */
export async function PATCH(request: NextRequest, { params }: Ctx) {
  const { id } = await params
  const row = await photoRow(id)
  if (!row) return notFound()
  const g = await guardCompanyVehicleHistory(row.company_id, true)
  if (g.error) return g.error
  const b = await readBody(request)
  if (!isStage(b.stage)) return NextResponse.json({ error: 'Nieznane oznaczenie zdjęcia.' }, { status: 400 })
  return result(await setPhotoStage(row.company_id, id, b.stage))
}

export async function DELETE(_r: NextRequest, { params }: Ctx) {
  const { id } = await params
  const row = await photoRow(id)
  if (!row) return notFound()
  const g = await guardCompanyVehicleHistory(row.company_id, true)
  if (g.error) return g.error
  return result(await deletePhoto(row.company_id, id))
}

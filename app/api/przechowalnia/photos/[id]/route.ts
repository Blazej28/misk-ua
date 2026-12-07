import { NextRequest, NextResponse } from 'next/server'
import { guardCompanyTires, notFound } from '@/lib/przechowalnia/api'
import { deletePhoto, photoRow, readPhoto } from '@/lib/przechowalnia/photos'

export const dynamic = 'force-dynamic'
type Ctx = { params: Promise<{ id: string }> }

/** GET — zdjęcie kompletu (tylko dla osób z dostępem do firmy; plik z prywatnego magazynu). */
export async function GET(_r: NextRequest, { params }: Ctx) {
  const { id } = await params
  const row = await photoRow(id)
  if (!row) return notFound()
  const g = await guardCompanyTires(row.company_id)
  if (g.error) return g.error
  const buf = await readPhoto(row.storage_path)
  if (!buf) return notFound()
  return new NextResponse(buf, { headers: { 'Content-Type': row.mime_type, 'Cache-Control': 'private, max-age=3600' } })
}

export async function DELETE(_r: NextRequest, { params }: Ctx) {
  const { id } = await params
  const row = await photoRow(id)
  if (!row) return notFound()
  const g = await guardCompanyTires(row.company_id, true)
  if (g.error) return g.error
  const r = await deletePhoto(row.company_id, id)
  return 'error' in r ? NextResponse.json(r, { status: 400 }) : NextResponse.json(r)
}

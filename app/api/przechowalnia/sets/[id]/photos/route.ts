import { NextRequest, NextResponse } from 'next/server'
import { errorJson, guardCompanyTires, notFound, rowCompany } from '@/lib/przechowalnia/api'
import { savePhoto } from '@/lib/przechowalnia/photos'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

/** POST (multipart, pola „file”) — zdjęcia kompletu do prywatnego magazynu. */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const companyId = await rowCompany('tire_sets', id)
  if (!companyId) return notFound()
  const g = await guardCompanyTires(companyId, true)
  if (g.error) return g.error
  const form = await request.formData().catch(() => null)
  const files = (form?.getAll('file') ?? []).filter(
    (f): f is File => typeof f === 'object' && f !== null && 'arrayBuffer' in f,
  )
  const ids: string[] = []
  for (const f of files.slice(0, 10)) {
    const r = await savePhoto(companyId, id, f, g.actor.id)
    if ('error' in r) return errorJson(r.error)
    ids.push(r.id)
  }
  return NextResponse.json({ ids })
}

import { NextRequest, NextResponse } from 'next/server'
import { guardCompanyTires, notFound } from '@/lib/przechowalnia/api'
import { draftCompany, draftPhoto } from '@/lib/przechowalnia/drafts'

export const dynamic = 'force-dynamic'

/** GET — zdjęcie szkicu (prywatny magazyn, tylko z dostępem do firmy). */
export async function GET(_r: NextRequest, { params }: { params: Promise<{ id: string; n: string }> }) {
  const { id, n } = await params
  const companyId = await draftCompany(id)
  if (!companyId) return notFound()
  const g = await guardCompanyTires(companyId)
  if (g.error) return g.error
  const photo = await draftPhoto(companyId, id, Math.max(0, Number(n) || 0))
  if (!photo) return notFound()
  return new NextResponse(photo.data, {
    headers: { 'Content-Type': photo.mime, 'Cache-Control': 'private, max-age=3600' },
  })
}

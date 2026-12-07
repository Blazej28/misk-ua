import { NextRequest, NextResponse } from 'next/server'
import { guardCompanyTires, notFound } from '@/lib/przechowalnia/api'
import { dismissDraft, draftCompany, getDraft } from '@/lib/przechowalnia/drafts'

export const dynamic = 'force-dynamic'
type Ctx = { params: Promise<{ id: string }> }

/** GET — szkic przyjęcia ze zdjęć (WhatsApp): odczyt AI, klient, liczba zdjęć. */
export async function GET(_r: NextRequest, { params }: Ctx) {
  const { id } = await params
  const companyId = await draftCompany(id)
  if (!companyId) return notFound()
  const g = await guardCompanyTires(companyId)
  if (g.error) return g.error
  const draft = await getDraft(companyId, id)
  if (!draft) return notFound()
  const { photos, ...rest } = draft
  return NextResponse.json({ draft: { ...rest, photo_count: photos?.length ?? 0 } })
}

/** DELETE — odrzucenie szkicu (zdjęcia zostają w magazynie, szkic znika z panelu). */
export async function DELETE(_r: NextRequest, { params }: Ctx) {
  const { id } = await params
  const companyId = await draftCompany(id)
  if (!companyId) return notFound()
  const g = await guardCompanyTires(companyId, true)
  if (g.error) return g.error
  await dismissDraft(companyId, id)
  return NextResponse.json({ ok: true })
}

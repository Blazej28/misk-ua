import { NextRequest, NextResponse } from 'next/server'
import { errorJson, guardCompanyTires, notFound, readBody, rowCompany } from '@/lib/przechowalnia/api'
import { getSetCard, setAction, updateSet } from '@/lib/przechowalnia/server'

export const dynamic = 'force-dynamic'
type Ctx = { params: Promise<{ id: string }> }

/** GET — karta kompletu: dane, klient, pojazd, miejsce, sezony, zdjęcia, historia, opłaty. */
export async function GET(_r: NextRequest, { params }: Ctx) {
  const { id } = await params
  const companyId = await rowCompany('tire_sets', id)
  if (!companyId) return notFound()
  const g = await guardCompanyTires(companyId)
  if (g.error) return g.error
  const card = await getSetCard(companyId, id)
  return card ? NextResponse.json(card) : notFound()
}

/** PATCH — zmiana opisu kompletu (sezon, rozmiar, DOT, felgi, TPMS, cena, notatki). */
export async function PATCH(request: NextRequest, { params }: Ctx) {
  const { id } = await params
  const companyId = await rowCompany('tire_sets', id)
  if (!companyId) return notFound()
  const g = await guardCompanyTires(companyId, true)
  if (g.error) return g.error
  const r = await updateSet(companyId, id, await readBody(request), g.actor)
  return 'error' in r ? errorJson(r.error) : NextResponse.json(r)
}

/** POST — akcja: release, receive, move, condition, service, note, dispose. */
export async function POST(request: NextRequest, { params }: Ctx) {
  const { id } = await params
  const companyId = await rowCompany('tire_sets', id)
  if (!companyId) return notFound()
  const g = await guardCompanyTires(companyId, true)
  if (g.error) return g.error
  const r = await setAction(companyId, id, await readBody(request), g.actor)
  return 'error' in r ? errorJson(r.error) : NextResponse.json(r)
}

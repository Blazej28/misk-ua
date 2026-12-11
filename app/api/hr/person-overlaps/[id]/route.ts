import { NextRequest, NextResponse } from 'next/server'
import { requireCompanyAccess } from '@/lib/auth/company-access'
import { overlapSummary } from '@/lib/hr/person-overlap/server'

export const dynamic = 'force-dynamic'

/** GET /api/hr/person-overlaps/[id]?companyId=… – zestawienie wypłat tej osobie z Kadr, z faktur i z wyciągu (uprawnienie Kadry). */
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const g = await requireCompanyAccess(request.nextUrl.searchParams.get('companyId'), { permission: 'hr' })
  if (g.error) return g.error
  if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ error: 'Zły identyfikator' }, { status: 400 })
  const summary = await overlapSummary(request.nextUrl.searchParams.get('companyId')!, id).catch(e => ({ error: (e as Error).message }))
  if (!summary) return NextResponse.json({ error: 'Nie znaleziono' }, { status: 404 })
  if ('error' in summary) return NextResponse.json(summary, { status: 500 })
  return NextResponse.json(summary)
}

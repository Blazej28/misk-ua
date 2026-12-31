import { NextRequest, NextResponse } from 'next/server'
import { guardCompany, dbError } from '@/lib/invoicing/api-guard'
import { saveSynonym } from '@/lib/invoicing/offer-synonyms'

export const dynamic = 'force-dynamic'

/**
 * POST /api/invoicing/offers/synonyms — zapamiętuje zaakceptowane dopasowanie punktu zapytania do pozycji cennika
 * { company_id, product_id, phrase }. Następne zapytanie z tym sformułowaniem trafi od razu w tę pozycję.
 */
export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const companyId = typeof body.company_id === 'string' ? body.company_id : null
  const g = await guardCompany(companyId, 'invoices', undefined, 'offers', true)
  if (g.error) return g.error
  const productId = typeof body.product_id === 'string' ? body.product_id : ''
  const phrase = typeof body.phrase === 'string' ? body.phrase : ''
  if (!productId || !phrase.trim())
    return NextResponse.json({ error: 'Brak pozycji albo sformułowania' }, { status: 400 })
  const r = await saveSynonym(companyId!, productId, phrase, g.user.id)
  if ('error' in r)
    return r.missing
      ? NextResponse.json(
          { error: 'Uruchom w Supabase skrypt scripts/078-synonimy-pozycji-ofert.sql', missing: true },
          { status: 500 },
        )
      : dbError(r.error)
  return NextResponse.json(r)
}

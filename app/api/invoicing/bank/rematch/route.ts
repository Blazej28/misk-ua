import { NextRequest, NextResponse } from 'next/server'
import { guardCompany } from '@/lib/invoicing/api-guard'
import { rematchUnmatched } from '@/lib/bank/save'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

/**
 * POST /api/invoicing/bank/rematch — body: { company_id }
 * Ponowne automatyczne dopasowanie tylko nierozliczonych operacji z wyciągów
 * (np. wydatków wczytanych, zanim działało dopasowanie do faktur zakupowych). Wymaga uprawnienia „finance”.
 */
export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => ({}))) as { company_id?: string }
  const g = await guardCompany(body.company_id, 'bank', undefined, undefined, true)
  if (g.error) return g.error
  try {
    const result = await rematchUnmatched(body.company_id!, g.user.id)
    return NextResponse.json(result)
  } catch (e) {
    console.error('[bank/rematch]', (e as Error).message)
    return NextResponse.json({ error: 'Nie udało się dopasować operacji' }, { status: 500 })
  }
}

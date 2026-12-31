import { NextRequest, NextResponse } from 'next/server'
import { apiError } from '@/lib/http/api-errors'
import { statsAuthorized } from '@/lib/country-stats/core'
import { localCountryStats } from '@/lib/country-stats/server'

export const dynamic = 'force-dynamic'

/**
 * GET – liczby tej wersji MiSK dla panelu superadmina „Kraje” w innej wersji (firmy, osoby, polecenia).
 * Tylko z nagłówkiem `Authorization: Bearer <MISK_STATS_TOKEN>`; zwraca same liczby, bez danych osobowych.
 */
export async function GET(request: NextRequest) {
  if (!statsAuthorized(request.headers.get('authorization'), process.env.MISK_STATS_TOKEN))
    return apiError(401, 'forbidden')
  try {
    return NextResponse.json(await localCountryStats(), { headers: { 'Cache-Control': 'no-store' } })
  } catch {
    return apiError(500, 'server')
  }
}

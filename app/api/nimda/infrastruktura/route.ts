import { apiError } from '@/lib/http/api-errors'
import { NextResponse } from 'next/server'
import { requireServiceAccess } from '@/lib/service-panel/access'
import { infrastructureReport } from '@/lib/infra/server'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

/**
 * GET /api/nimda/infrastruktura — Serwery i bazy MiSK PL (firma MiSK → „Serwery i bazy”): wielkość serwera,
 * pamięć, procesor, dysk, rozmiary baz, tabel i indeksów, szczyty z 24 h / 7 dni, prędkość MiSKi i kompendium.
 * Superadmin i Administratorzy MiSK. Bez danych firm (sam katalog bazy i liczniki).
 */
export async function GET() {
  const g = await requireServiceAccess()
  if (g.error) return g.error
  try {
    return NextResponse.json(
      { success: true, ...(await infrastructureReport()) },
      { headers: { 'Cache-Control': 'no-store' } },
    )
  } catch (e) {
    console.error('[nimda/infrastruktura]', (e as Error).message)
    return apiError(500, 'database')
  }
}

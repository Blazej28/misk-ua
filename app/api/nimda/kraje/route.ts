import { NextResponse } from 'next/server'
import { requireSuperAdminUser } from '@/lib/auth/company-access'
import { allCountryStats } from '@/lib/country-stats/server'
import { countryTotals } from '@/lib/country-stats/core'

export const dynamic = 'force-dynamic'
export const maxDuration = 30

/** GET – panel superadmina „Kraje”: firmy, osoby i polecenia w każdej wersji MiSK. */
export async function GET() {
  const a = await requireSuperAdminUser()
  if (a.error) return a.error
  const rows = await allCountryStats()
  return NextResponse.json({ rows, totals: countryTotals(rows) }, { headers: { 'Cache-Control': 'no-store' } })
}

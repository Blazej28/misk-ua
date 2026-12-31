import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { sampleInfrastructure } from '@/lib/infra/server'
import { cronAuthorized } from '@/lib/security/cron-auth'
import { safeErrorText } from '@/lib/security/safe-error'
import { withCronRun } from '@/lib/cron/run'
import { cronWatchdog } from '@/lib/cron/watchdog'

/**
 * GET /api/cron/infrastruktura — co 15 minut: stan baz MiSK PL (pamięć, procesor, dysk, rozmiar bazy, połączenia,
 * czas odpowiedzi) do misk_infra_samples – z tego firma MiSK → „Serwery i bazy” liczy szczyty z 24 h i 7 dni.
 * Sprząta pomiary starsze niż 90 dni. Przy okazji strażnik cronów: zadania, które dawno nie skończyły się
 * poprawnie (albo nie wystartowały), trafiają do logu błędów. Authorization: Bearer <CRON_SECRET>.
 */
export const maxDuration = 60
export const dynamic = 'force-dynamic'

async function handler(request: NextRequest) {
  if (!cronAuthorized(request)) return apiError(401, 'login')
  // Strażnik nie jest krokiem tego zadania: jego wynik idzie do logu i karty, nie psuje stanu „infrastruktura”
  const watchdog = await cronWatchdog().catch(e => ({ unavailable: safeErrorText(e) }))
  try {
    return NextResponse.json({ ...(await sampleInfrastructure()), watchdog })
  } catch (e) {
    return NextResponse.json({ error: safeErrorText(e), watchdog })
  }
}

export const GET = withCronRun('infrastruktura', handler)

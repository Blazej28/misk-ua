import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse, after } from 'next/server'
import { retryMissingPkd } from '@/lib/registry/pkd-retry'
import { activeRun, createRun, remainingCount, runHop } from '@/lib/ksef/xml-runs'
import { cronAuthorized } from '@/lib/security/cron-auth'
import { withCronRun } from '@/lib/cron/run'

/**
 * GET /api/cron/ksef-xml?run=ID&hop=N — pobiera z KSeF treść (XML z pozycjami) faktur zakupowych i sprzedażowych, których jeszcze nie ma.
 * Bez `run`: zaczyna nowy przebieg (co godzinę z vercel.json, po synchronizacji KSeF, z MiSKi, z zestawienia sprzedaży),
 * chyba że jakiś już trwa albo nic nie brakuje.
 * Jedna partia trwa ~4,5 min (limit funkcji Vercela 300 s); gdy zostają faktury, partia sama wywołuje
 * następną (najwyżej MAX_HOPS), a postęp zapisuje w ksef_xml_runs (panel /nimda pokazuje go na żywo).
 * Autoryzacja: Authorization: Bearer <CRON_SECRET>.
 */
export const maxDuration = 300
export const dynamic = 'force-dynamic'

async function handler(request: NextRequest) {
  if (!cronAuthorized(request)) {
    return apiError(401, 'login')
  }
  const params = request.nextUrl.searchParams
  const hop = Math.max(0, Math.floor(Number(params.get('hop')) || 0))
  let runId = params.get('run')
  if (!runId) {
    // Przy okazji (co godzinę): PKD firm, którym rejestr nie oddał go przy zakładaniu
    if (params.get('trigger') === 'hourly')
      after(() =>
        retryMissingPkd()
          .then(r => r.checked && console.info('[pkd-retry]', JSON.stringify(r)))
          .catch(() => undefined),
      )
    const active = await activeRun()
    if (active) return NextResponse.json({ ok: true, skipped: 'Pobieranie już trwa', run: active.id })
    // Wywołanie co godzinę (vercel.json): bez brakującej treści nie zakładamy przebiegu
    if ((await remainingCount()) === 0) return NextResponse.json({ ok: true, skipped: 'Nic do pobrania' })
    runId = (await createRun(params.get('trigger') || 'cron')).id
  }
  const result = await runHop(runId, hop)
  return NextResponse.json({ ok: true, run: runId, hop, ...result })
}

export const GET = withCronRun('ksef-xml', handler)

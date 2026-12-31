import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { dueShopConnections, syncAll, syncShop } from '@/lib/ecommerce/server'
import { cronAuthorized } from '@/lib/security/cron-auth'
import { safeErrorText } from '@/lib/security/safe-error'
import { withCronRun } from '@/lib/cron/run'
import { runJobs } from '@/lib/cron/jobs'
import { envConcurrency } from '@/lib/cron/pool'

/**
 * GET /api/cron/ecommerce-sync — co 3 godziny (vercel.json). Pobiera zamówienia i operacje ze wszystkich połączeń
 * (Allegro, PayPal) i łączy je z fakturami i wyciągiem. Authorization: Bearer <CRON_SECRET>.
 */
export const maxDuration = 300
export const dynamic = 'force-dynamic'

async function handler(request: NextRequest) {
  if (!cronAuthorized(request)) {
    return apiError(401, 'login')
  }
  // `error` na górze = nieudany przebieg w /nimda/bledy (lib/cron/run.ts pomija błędy w tablicach – audyt PERF-14)
  const deadline = Date.now() + 270_000
  try {
    const queue = await runJobs({
      kind: 'sklepy',
      path: '/api/cron/ecommerce-sync',
      secret: process.env.CRON_SECRET as string,
      searchParams: request.nextUrl.searchParams,
      due: async () => (await dueShopConnections()).map(c => ({ key: c.id, companyId: c.company_id })),
      run: job => syncShop(job.companyId as string, job.key),
      deadline,
      concurrency: envConcurrency('SHOP_SYNC_CONCURRENCY', 2),
      minMs: 30_000,
    })
    if (queue) {
      const all = queue.failed > 1 && queue.done === 0
      return NextResponse.json({
        queue,
        ...(all && !queue.error ? { error: `Żaden z ${queue.failed} sklepów się nie zsynchronizował` } : {}),
      })
    }
    const results = await syncAll(deadline)
    const failed = results.filter(r => !r.ok)
    // Jeden sklep z wygasłą zgodą to sprawa firmy (widzi błąd u siebie); wszystkie naraz to awaria
    const all = results.length > 1 && failed.length === results.length
    return NextResponse.json({
      results,
      failed: failed.length,
      ...(all ? { error: `Żaden z ${results.length} sklepów się nie zsynchronizował: ${failed[0].error}` } : {}),
    })
  } catch (e) {
    return NextResponse.json({ results: [], error: safeErrorText(e) })
  }
}

export const GET = withCronRun('ecommerce-sync', handler)

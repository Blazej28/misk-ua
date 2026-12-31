import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { companiesToRematch, rematchCompany, runScheduledRematch } from '@/lib/bank/save'
import { cronAuthorized } from '@/lib/security/cron-auth'
import { safeErrorText } from '@/lib/security/safe-error'
import { withCronRun } from '@/lib/cron/run'
import { runJobs } from '@/lib/cron/jobs'
import { envConcurrency } from '@/lib/cron/pool'

/**
 * GET /api/cron/bank-rematch — co godzinę (vercel.json). Ponownie dopasowuje nierozliczone operacje z wyciągów
 * do faktur sprzedaży i zakupowych, bez pobierania z banku (to robi bank-sync co 6 godzin, limit PSD2).
 * Dzięki temu faktury z KSeF, poprawki reguł i ręczne korekty rozliczają się same, bez „Dopasuj ponownie”.
 * Authorization: Bearer <CRON_SECRET>.
 */
export const maxDuration = 300
export const dynamic = 'force-dynamic'

async function handler(request: NextRequest) {
  if (!cronAuthorized(request)) {
    return apiError(401, 'login')
  }
  const queue = await runJobs({
    kind: 'bank-rematch',
    path: '/api/cron/bank-rematch',
    secret: process.env.CRON_SECRET as string,
    searchParams: request.nextUrl.searchParams,
    due: async () => (await companiesToRematch()).map(id => ({ key: id, companyId: id })),
    run: async job => void (await rematchCompany(job.key)),
    deadline: Date.now() + 270_000,
    concurrency: envConcurrency('BANK_REMATCH_CONCURRENCY', 2),
    minMs: 60_000,
    retrySeconds: 900,
  }).catch(e => ({ error: safeErrorText(e) }))
  if (queue) return NextResponse.json({ queue })
  const rematch = await runScheduledRematch(Date.now() + 270_000).catch(e => ({ error: safeErrorText(e) }))
  return NextResponse.json({ rematch })
}

export const GET = withCronRun('bank-rematch', handler)

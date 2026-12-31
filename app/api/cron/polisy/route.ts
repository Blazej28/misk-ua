import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { runPolicyReminders } from '@/lib/insurance/reminders'
import { cronAuthorized } from '@/lib/security/cron-auth'
import { safeErrorText } from '@/lib/security/safe-error'
import { syncAllPolicyVehicles } from '@/lib/vehicles/policy-match'
import { withCronRun } from '@/lib/cron/run'

/**
 * GET /api/cron/polisy — 3 razy dziennie (vercel.json): przypomnienia o końcu polis i o potwierdzeniu płatności
 * (kolejka, więc kolejny przebieg tylko dokańcza i ponawia nieudane), a potem przypisanie polis do aut z Pojazdów.
 * Osobno od /api/cron/daily, żeby duża liczba polis miała własny limit czasu. Authorization: Bearer <CRON_SECRET>.
 */
export const maxDuration = 300
export const dynamic = 'force-dynamic'

const err = (e: unknown) => ({ error: safeErrorText(e) })

async function handler(request: NextRequest) {
  if (!cronAuthorized(request)) {
    return apiError(401, 'login')
  }
  const start = Date.now()
  const reminders = await runPolicyReminders(start + 220_000).catch(err)
  const vehicles = await syncAllPolicyVehicles(start + 260_000).catch(err)
  return NextResponse.json({ reminders, vehicles })
}

export const GET = withCronRun('polisy', handler)

import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { runEventCron } from '@/lib/client-comm/notify'
import { CLIENT_COMM_ENABLED } from '@/lib/client-comm/enabled'
import { deliverRecentInvoices } from '@/lib/invoicing/misk-delivery'
import { cronAuthorized } from '@/lib/security/cron-auth'
import { safeErrorText } from '@/lib/security/safe-error'
import { withCronRun } from '@/lib/cron/run'

/**
 * GET /api/cron/client-notify — co godzinę (vercel.json): powiadomienia klientów firm o wystawionej fakturze
 * i zbliżającym się terminie płatności (tylko firmy, które zapisały te szablony). Authorization: Bearer <CRON_SECRET>.
 */
export const maxDuration = 60
export const dynamic = 'force-dynamic'

async function handler(request: NextRequest) {
  if (!cronAuthorized(request)) {
    return apiError(401, 'login')
  }
  // Moduł schowany → żadnych automatycznych wiadomości do klientów firm
  const r = !CLIENT_COMM_ENABLED
    ? { skipped: 'client_comm_hidden' }
    : await runEventCron(Date.now() + 35_000).catch(e => ({ error: safeErrorText(e) }))
  // Zapas: faktury z ostatnich dni, które nie dotarły do Zakupów nabywcy używającego MiSK (np. błąd przy wystawieniu)
  const misk = await deliverRecentInvoices(Date.now() + 15_000).catch(e => ({ error: safeErrorText(e) }))
  return NextResponse.json({ ...r, misk })
}

export const GET = withCronRun('client-notify', handler)

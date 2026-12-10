import { NextRequest, NextResponse } from 'next/server'
import { runEventCron } from '@/lib/client-comm/notify'
import { deliverRecentInvoices } from '@/lib/invoicing/misk-delivery'

/**
 * GET /api/cron/client-notify — co godzinę (vercel.json): powiadomienia klientów firm o wystawionej fakturze
 * i zbliżającym się terminie płatności (tylko firmy, które zapisały te szablony). Authorization: Bearer <CRON_SECRET>.
 */
export const maxDuration = 60
export const dynamic = 'force-dynamic'

export async function GET(request: NextRequest) {
  const secret = process.env.CRON_SECRET
  if (!secret || request.headers.get('authorization') !== `Bearer ${secret}`) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }
  const r = await runEventCron(Date.now() + 35_000).catch(e => ({ error: (e as Error).message }))
  // Zapas: faktury z ostatnich dni, które nie dotarły do Zakupów nabywcy używającego MiSK (np. błąd przy wystawieniu)
  const misk = await deliverRecentInvoices(Date.now() + 15_000).catch(e => ({ error: (e as Error).message }))
  return NextResponse.json({ ...r, misk })
}

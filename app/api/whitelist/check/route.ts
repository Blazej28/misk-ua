import { NextRequest, NextResponse } from 'next/server'
import { guardCompany } from '@/lib/invoicing/api-guard'
import { checkWhitelist } from '@/lib/bank/whitelist'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

/**
 * POST /api/whitelist/check { company_id, items: [{ key, nip, account }] } – sprawdza rachunki odbiorców na białej liście VAT.
 * Zwraca status każdej pozycji i identyfikator zapytania MF (dowód sprawdzenia).
 */
export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => ({}))
  const g = await guardCompany(body.company_id, undefined, 'finance', undefined, false)
  if (g.error) return g.error
  const items = (Array.isArray(body.items) ? body.items : []).slice(0, 50) as {
    key?: unknown
    nip?: unknown
    account?: unknown
  }[]
  if (!items.length) return NextResponse.json({ error: 'Brak rachunków do sprawdzenia' }, { status: 400 })
  const results = await Promise.all(
    items.map(async i => ({
      key: String(i.key ?? ''),
      ...(await checkWhitelist(String(i.nip ?? ''), String(i.account ?? ''))),
    })),
  )
  return NextResponse.json(
    { checked_at: new Date().toISOString(), results },
    { headers: { 'Cache-Control': 'no-store' } },
  )
}

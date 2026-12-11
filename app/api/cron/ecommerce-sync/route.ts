import { NextRequest, NextResponse } from 'next/server'
import { syncAll } from '@/lib/ecommerce/server'

/**
 * GET /api/cron/ecommerce-sync — co 3 godziny (vercel.json). Pobiera zamówienia i operacje ze wszystkich połączeń
 * (Prom.ua, Rozetka, PayPal) i łączy je z fakturami i wyciągiem. Authorization: Bearer <CRON_SECRET>.
 */
export const maxDuration = 300
export const dynamic = 'force-dynamic'

export async function GET(request: NextRequest) {
  const secret = process.env.CRON_SECRET
  if (!secret || request.headers.get('authorization') !== `Bearer ${secret}`) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }
  const results = await syncAll(Date.now() + 270_000).catch(e => [{ id: '-', ok: false, error: (e as Error).message }])
  return NextResponse.json({ results })
}

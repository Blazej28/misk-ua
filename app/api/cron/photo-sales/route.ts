import { NextRequest, NextResponse } from 'next/server'
import { draftPendingPhotoSales } from '@/lib/documents/photo-review'

/**
 * GET /api/cron/photo-sales — zaległe zdjęcia faktur sprzedaży spoza KSeF: szkic, a przy pewnym odczycie
 * od razu wystawiona (bez KSeF). Wywoływane z /api/cron/daily. Autoryzacja: Authorization: Bearer <CRON_SECRET>.
 */
export const maxDuration = 300
export const dynamic = 'force-dynamic'

export async function GET(request: NextRequest) {
  const secret = process.env.CRON_SECRET
  if (!secret || request.headers.get('authorization') !== `Bearer ${secret}`) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }
  const result = await draftPendingPhotoSales({ deadline: Date.now() + 270_000, max: 30 }).catch(e => ({ error: (e as Error).message }))
  return NextResponse.json({ ok: true, result })
}

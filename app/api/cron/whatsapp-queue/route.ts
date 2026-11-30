import { NextRequest, NextResponse } from 'next/server'
import { retryQueuedTemplates } from '@/lib/whatsapp/send'
import { metaConfigured } from '@/lib/whatsapp/meta'

/**
 * GET /api/cron/whatsapp-queue — co godzinę (vercel.json): gdy ktoś ma wiadomości WhatsApp w kolejce,
 * a powiadomienie (szablon Meta) jeszcze mu nie wyszło, np. bo szablon czekał na zatwierdzenie, ponawia je.
 * Najwyżej jeden szablon na 23 h na numer. Autoryzacja: Authorization: Bearer <CRON_SECRET>.
 */
export const maxDuration = 60
export const dynamic = 'force-dynamic'

export async function GET(request: NextRequest) {
  const secret = process.env.CRON_SECRET
  if (!secret || request.headers.get('authorization') !== `Bearer ${secret}`) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }
  if (!metaConfigured()) return NextResponse.json({ skipped: 'meta not configured' })
  const r = await retryQueuedTemplates()
  return NextResponse.json(r)
}

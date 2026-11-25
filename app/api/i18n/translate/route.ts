import { NextRequest, NextResponse } from 'next/server'
import { isTargetLanguage } from '@/lib/i18n/core'
import { translateUi } from '@/lib/i18n/server'

export const dynamic = 'force-dynamic'
export const maxDuration = 120

/**
 * POST /api/i18n/translate — tłumaczenia napisów interfejsu (body: { lang, texts }).
 * Bez logowania (strona logowania też jest tłumaczona): serwer tłumaczy wyłącznie napisy
 * z katalogu programu, więc koszt jest ograniczony, a dane firm nie trafiają do SI.
 */
export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => ({}))) as { lang?: unknown; texts?: unknown }
  if (!isTargetLanguage(body.lang)) return NextResponse.json({ error: 'Nieznany język' }, { status: 400 })
  const texts = Array.isArray(body.texts) ? body.texts.filter((t): t is string => typeof t === 'string' && t.length <= 600) : []
  const translations = await translateUi(body.lang, texts)
  return NextResponse.json({ translations }, { headers: { 'Cache-Control': 'no-store' } })
}

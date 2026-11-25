import { NextRequest, NextResponse } from 'next/server'
import { requireUser } from '@/lib/auth/company-access'
import { isTargetLanguage } from '@/lib/i18n/core'
import { translateUi } from '@/lib/i18n/server'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

/**
 * POST /api/i18n/translate — tłumaczenia napisów interfejsu (body: { lang, texts }).
 * Zwraca { translations: { "polski napis": "tłumaczenie" } }; napisy spoza programu pomija.
 */
export async function POST(request: NextRequest) {
  const g = await requireUser()
  if (g.error) return g.error
  const body = (await request.json().catch(() => ({}))) as { lang?: unknown; texts?: unknown }
  if (!isTargetLanguage(body.lang)) return NextResponse.json({ error: 'Nieznany język' }, { status: 400 })
  const texts = Array.isArray(body.texts) ? body.texts.filter((t): t is string => typeof t === 'string' && t.length <= 600) : []
  const translations = await translateUi(body.lang, texts)
  return NextResponse.json({ translations }, { headers: { 'Cache-Control': 'no-store' } })
}

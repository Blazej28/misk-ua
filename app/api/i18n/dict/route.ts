import { NextRequest, NextResponse } from 'next/server'
import { isTargetLanguage } from '@/lib/i18n/core'
import { fullDictionary } from '@/lib/i18n/server'

export const dynamic = 'force-dynamic'

/** GET /api/i18n/dict?lang=en — cały słownik języka (tylko napisy programu, bez danych firm). */
export async function GET(request: NextRequest) {
  const lang = request.nextUrl.searchParams.get('lang')
  if (!isTargetLanguage(lang)) return NextResponse.json({ error: 'Nieznany język' }, { status: 400 })
  try {
    const dict = await fullDictionary(lang)
    return NextResponse.json(
      { dict },
      { headers: { 'Cache-Control': 'public, max-age=0, s-maxage=300, stale-while-revalidate=86400' } },
    )
  } catch {
    return NextResponse.json({ error: 'Słownik chwilowo niedostępny' }, { status: 503 })
  }
}

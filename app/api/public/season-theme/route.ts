import { NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { parseSeasonMode, SEASON_SETTING_KEY } from '@/lib/season-theme'

/**
 * Wybrany przez superadmina tryb motywu sezonowego (auto / off / konkretny motyw).
 * Publiczne, bo dekoracje są też na stronie logowania; zwraca tylko to jedno ustawienie.
 */
export async function GET() {
  let mode = 'auto'
  try {
    const { data } = await createServiceRoleClient()
      .from('system_settings')
      .select('value')
      .eq('key', SEASON_SETTING_KEY)
      .maybeSingle()
    mode = parseSeasonMode(data?.value)
  } catch {
    /* brak ustawienia = automatycznie */
  }
  // Dekoracja: strona dostaje od razu ostatnią zapamiętaną odpowiedź, a świeża pobiera się w tle.
  // Przy 5 minutach prawie każde wejście czekało na uruchomienie funkcji (mediana 0,66 s w produkcji).
  return NextResponse.json(
    { mode },
    { headers: { 'Cache-Control': 'public, max-age=0, s-maxage=60, stale-while-revalidate=86400' } },
  )
}

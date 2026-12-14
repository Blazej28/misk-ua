import { FEATURES } from '@/lib/marketing/features'

/**
 * Publiczna lista nowości tej wersji (NEWS z lib/marketing/features.ts) dla strony misk.work:
 * sekcja „Nowości” w języku tej wersji bierze ją stąd (repo misk-pl, lib/global-site/news.ts),
 * więc misk.work nie wymaga ręcznej aktualizacji. Plik budowany przy wdrożeniu (statyczny), bez danych firm.
 */
export const dynamic = 'force-static'

export function GET() {
  const items = [...(FEATURES.news?.items ?? [])]
    .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0))
    .slice(0, 30)
    .map(n => ({ date: n.date, name: n.name, text: n.text, for: n.for, where: n.where ?? null }))
  return Response.json(
    { lang: FEATURES.lang, updated: FEATURES.today ?? items[0]?.date ?? null, items },
    { headers: { 'Cache-Control': 'public, max-age=600, s-maxage=3600', 'Access-Control-Allow-Origin': '*' } },
  )
}

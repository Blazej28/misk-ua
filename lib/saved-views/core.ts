/**
 * Zapisane widoki list (Faktury: Sprzedaż i Zakupy): nazwa + zakładka + filtry z adresu strony
 * (miesiąc, status, szukaj…). Widok jest osobisty (konto osoby), działa w każdej firmie.
 * Zapis w office_saved_views z config.list (Tablica statusów ma tam swoje widoki bez „list”).
 */

export const SAVED_VIEW_LISTS = ['faktury'] as const
export type SavedViewList = (typeof SAVED_VIEW_LISTS)[number]

export const MAX_VIEWS_PER_LIST = 20
export const MAX_VIEW_NAME = 60

export interface SavedListView {
  id: string
  name: string
  tab: string | null
  query: string
}

export const isSavedViewList = (v: unknown): v is SavedViewList =>
  typeof v === 'string' && (SAVED_VIEW_LISTS as readonly string[]).includes(v)

/**
 * Z adresu strony zostawia tylko zakładkę i dozwolone filtry listy (bez `back`, `firma`, `faktura`…),
 * w stałej kolejności – ten sam zestaw filtrów daje ten sam zapis.
 */
export function viewFromSearch(
  search: string,
  allowed: readonly string[],
  now: Date = new Date(),
): { tab: string | null; query: string } {
  const sp = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search)
  const out = new URLSearchParams()
  // Bieżący miesiąc (lista ustawia go sama) nie jest zapisywany: widok „Nieopłacone” pokaże zawsze bieżący miesiąc.
  const thisMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`
  for (const k of allowed) {
    const v = sp.get(k)
    if (k === 'm' && v === thisMonth) continue
    if (v) out.set(k, v.slice(0, 200))
  }
  return { tab: sp.get('tab') || null, query: out.toString() }
}

/** Adres listy po wybraniu widoku: obecne parametry bez starych filtrów + zakładka i filtry widoku. */
export function applyViewToSearch(
  current: string,
  view: { tab: string | null; query: string },
  allowed: readonly string[],
): string {
  const sp = new URLSearchParams(current.startsWith('?') ? current.slice(1) : current)
  for (const k of allowed) sp.delete(k)
  sp.delete('back')
  if (view.tab) sp.set('tab', view.tab)
  const v = new URLSearchParams(view.query)
  for (const k of allowed) {
    const x = v.get(k)
    if (x) sp.set(k, x)
  }
  return sp.toString()
}

/** Czyści nazwę widoku; pusta = null. */
export function cleanViewName(name: unknown): string | null {
  if (typeof name !== 'string') return null
  const n = name.replace(/\s+/g, ' ').trim().slice(0, MAX_VIEW_NAME)
  return n || null
}

/** Wiersz z bazy → widok listy (albo null, gdy to nie widok tej listy). */
export function rowToView(
  row: { id: unknown; name: unknown; config: unknown },
  list: SavedViewList,
): SavedListView | null {
  const c = (row.config ?? {}) as { list?: unknown; tab?: unknown; query?: unknown }
  if (c.list !== list) return null
  return {
    id: String(row.id),
    name: String(row.name ?? ''),
    tab: typeof c.tab === 'string' && c.tab ? c.tab : null,
    query: typeof c.query === 'string' ? c.query : '',
  }
}

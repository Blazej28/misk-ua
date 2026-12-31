'use client'

/**
 * „Wstecz” wraca tam, skąd użytkownik przyszedł – nie na sztywną listę.
 *
 * - Strzałka „Wstecz” (link z ikoną strzałki w lewo albo z `data-back`) cofa w historii karty,
 *   gdy poprzednia strona jest z tej aplikacji. Adres z `href` zostaje tylko zapasem:
 *   strona otwarta w nowej karcie, z linku w e-mailu albo po wpisaniu adresu.
 * - Poprzednie wpisy z tą samą ścieżką (zmiana zakładki/filtra na tej stronie) i formularze
 *   (nowy/edycja) są pomijane – „Wstecz” nie otwiera ponownie zapisanego formularza.
 * - Po cofnięciu (strzałką albo przyciskiem przeglądarki) strona wraca do zapamiętanego
 *   przewinięcia. Listy z `lib/list-scroll.ts` ustawiają jeszcze dokładnie kliknięty wiersz.
 */

type Entry = { key: string; index: number; url: string | null }
type NavApi = { currentEntry?: Entry | null; entries?: () => Entry[] }

const STACK_KEY = 'misk-nav-stack'
const SCROLL_KEY = 'misk-nav-scroll'
const MAX_STACK = 60
const MAX_SCROLL = 80
const RESTORE_MS = 8000

/** Strony, na które „Wstecz” nie cofa (logowanie itp.) – wtedy idzie pod adres zapasowy. */
const STOP = /^\/(login|register|auth|logout|ksef-auth|welcome)(\/|$)/
/** Formularze pomijane przy cofaniu (po zapisie nie wracamy do formularza). */
const FORM = /\/(new|nowa|nowy|nowe|edit|edytuj|edycja)(\/|$)/

const navApi = (): NavApi | null => {
  if (typeof window === 'undefined') return null
  const n = (window as Window & { navigation?: NavApi }).navigation
  return n && n.currentEntry && typeof n.entries === 'function' ? n : null
}

const parse = (url: string | null | undefined) => {
  if (!url) return null
  try {
    return new URL(url, window.location.origin)
  } catch {
    return null
  }
}

const readJson = <T>(key: string, empty: T): T => {
  try {
    return (JSON.parse(sessionStorage.getItem(key) ?? 'null') as T) ?? empty
  } catch {
    return empty
  }
}
const writeJson = (key: string, v: unknown) => {
  try {
    sessionStorage.setItem(key, JSON.stringify(v))
  } catch {}
}

export type PrevEntry = { url: string; steps: number }

/** Poprzednia strona tej aplikacji w historii karty albo null (wtedy działa adres zapasowy). */
export function previousAppEntry(): PrevEntry | null {
  if (typeof window === 'undefined') return null
  const here = window.location.pathname
  const nav = navApi()
  if (nav) {
    // Navigation API: lista zawiera tylko wpisy z tej domeny, więc to na pewno aplikacja
    const list = nav.entries!()
    const cur = nav.currentEntry!.index
    for (let i = cur - 1; i >= 0; i--) {
      const u = parse(list[i]?.url)
      if (!u || u.origin !== window.location.origin) return null
      if (u.pathname === here || FORM.test(u.pathname)) continue
      if (STOP.test(u.pathname)) return null
      return { url: `${u.pathname}${u.search}`, steps: cur - i }
    }
    return null
  }
  // Przeglądarki bez Navigation API: własny zapis odwiedzonych stron w tej karcie
  if (window.history.length < 2) return null
  const stack = readJson<string[]>(STACK_KEY, [])
  const prev = parse(stack[stack.length - 2])
  if (!prev || prev.pathname === here || STOP.test(prev.pathname) || FORM.test(prev.pathname)) return null
  return { url: `${prev.pathname}${prev.search}`, steps: 1 }
}

/** Czy „Wstecz” cofnie w historii (a nie pójdzie pod adres zapasowy). */
export const canGoBackInApp = () => previousAppEntry() !== null

/**
 * Cofa do poprzedniej strony aplikacji; gdy jej nie ma – przechodzi pod `fallback`.
 * Zwraca true, gdy cofnięto w historii.
 */
export function goBackInApp(fallback?: string | null, push?: (href: string) => void): boolean {
  const prev = previousAppEntry()
  if (prev) {
    if (prev.steps > 1) window.history.go(-prev.steps)
    else window.history.back()
    return true
  }
  if (fallback) {
    if (push) push(fallback)
    else window.location.assign(fallback)
  }
  return false
}

/** Zapis odwiedzonej strony (tylko dla przeglądarek bez Navigation API). */
export function trackNavigation(popped: boolean) {
  if (navApi()) return
  const url = `${window.location.pathname}${window.location.search}`
  const stack = readJson<string[]>(STACK_KEY, [])
  const path = (s?: string) => parse(s)?.pathname
  const top = stack[stack.length - 1]
  if (top && path(top) === window.location.pathname) stack[stack.length - 1] = url
  else if (popped && path(stack[stack.length - 2]) === window.location.pathname) {
    stack.pop()
    stack[stack.length - 1] = url
  } else stack.push(url)
  writeJson(STACK_KEY, stack.slice(-MAX_STACK))
}

// ── Przewinięcie strony ──────────────────────────────────────────────────────────────

/** Element, który się przewija: `main.dashboard-main` z własnym paskiem albo całe okno. */
export const pageScroller = (): HTMLElement | null => {
  const m = document.querySelector('main.dashboard-main') as HTMLElement | null
  if (!m) return null
  const oy = getComputedStyle(m).overflowY
  return (oy === 'auto' || oy === 'scroll') && m.scrollHeight - m.clientHeight > 1 ? m : null
}

const scrollY = () => {
  const m = pageScroller()
  return m ? m.scrollTop : window.scrollY
}

/** Klucz bieżącego wpisu historii (ten sam adres odwiedzony dwa razy ma osobne miejsca). */
export const entryKey = () => navApi()?.currentEntry?.key ?? `${window.location.pathname}${window.location.search}`

let restoring = false

/** Zapamiętuje przewinięcie bieżącej strony (wołane przy przewijaniu). */
export function saveScroll() {
  if (restoring) return
  const map = readJson<Record<string, [number, number]>>(SCROLL_KEY, {})
  map[entryKey()] = [Math.round(scrollY()), Date.now()]
  const keys = Object.keys(map)
  if (keys.length > MAX_SCROLL) {
    keys
      .sort((a, b) => map[a][1] - map[b][1])
      .slice(0, keys.length - MAX_SCROLL)
      .forEach(k => delete map[k])
  }
  writeJson(SCROLL_KEY, map)
}

/** Zapamiętane przewinięcie wpisu (odczyt tuż po cofnięciu, zanim nowa strona przewinie). */
export const savedScroll = (key: string): number | null =>
  readJson<Record<string, [number, number]>>(SCROLL_KEY, {})[key]?.[0] ?? null

let loadChecked = false
/** Raz na wczytanie strony: czy przeglądarka wczytała ją od nowa przez „Wstecz”/„Dalej” albo odświeżenie. */
export function loadedAgain(): boolean {
  if (loadChecked) return false
  loadChecked = true
  const nav = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined
  return nav?.type === 'back_forward' || nav?.type === 'reload'
}

/** Zdarzenie: lista z `list-scroll` sama ustawia wiersz – ogólne przywracanie ustępuje. */
export const LIST_RESTORE_EVENT = 'misk:list-restore'

/**
 * Przywraca przewinięcie `y` po cofnięciu: treść doczytuje się chwilę, więc pilnujemy
 * pozycji przez kilka sekund. Ruch użytkownika albo przywracanie listy kończy pilnowanie.
 */
export function restoreScroll(y: number): () => void {
  let stop = false
  let frame = 0
  const start = performance.now()
  restoring = true
  const end = () => {
    if (stop) return
    stop = true
    restoring = false
    cancelAnimationFrame(frame)
    events.forEach(ev => window.removeEventListener(ev, end))
  }
  const events = ['wheel', 'touchstart', 'keydown', 'mousedown', LIST_RESTORE_EVENT] as const
  events.forEach(ev => window.addEventListener(ev, end, { passive: true }))
  const apply = () => {
    if (stop) return
    const m = pageScroller()
    if (m) {
      if (Math.abs(m.scrollTop - y) > 1) m.scrollTop = y
    } else if (Math.abs(window.scrollY - y) > 1) window.scrollTo(0, y)
    if (performance.now() - start < RESTORE_MS) frame = requestAnimationFrame(apply)
    else end()
  }
  frame = requestAnimationFrame(apply)
  return end
}

/** Czy kliknięty link to strzałka „Wstecz”. */
export function isBackLink(a: HTMLAnchorElement) {
  if (a.closest('[data-no-back]')) return false
  return a.hasAttribute('data-back') || !!a.querySelector('svg.lucide-arrow-left')
}

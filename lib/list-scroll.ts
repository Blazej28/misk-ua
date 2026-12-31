'use client'

import { useEffect, type MouseEvent } from 'react'
import { useRouter } from 'next/navigation'
import { LIST_RESTORE_EVENT } from '@/lib/nav-back'

/**
 * Listy faktur: po powrocie z podglądu faktury lista wraca w to samo miejsce.
 *
 * Przy otwarciu faktury zapisujemy (sessionStorage): adres listy, przewinięcie oraz
 * pozycję klikniętego wiersza względem góry ekranu. Po powrocie, gdy lista się wczyta,
 * przewijamy tak, żeby ten wiersz był tam, gdzie był – nawet jeśli karty nad listą
 * wczytają się chwilę później. Przewinięcie kółkiem / dotykiem przerywa przywracanie.
 */

type Saved = { y: number; url: string; t: number; row?: string; rowTop?: number; r?: number }

const MAX_AGE_MS = 60 * 60 * 1000
const KEEP_MS = 8000
const RESTORE_WINDOW_MS = 12_000

/**
 * Element, który naprawdę się przewija. Panel ma `main.dashboard-main` z overflow-auto, ale
 * jego rodzic ma tylko min-height, więc zwykle przewija się całe okno (main rośnie z treścią).
 * Bierzemy `main` tylko wtedy, gdy faktycznie ma własny pasek przewijania; inaczej okno.
 */
const scroller = () => {
  const m = document.querySelector('main.dashboard-main') as HTMLElement | null
  if (!m) return null
  const oy = getComputedStyle(m).overflowY
  return (oy === 'auto' || oy === 'scroll') && m.scrollHeight - m.clientHeight > 1 ? m : null
}

/** Adres bez kolejności parametrów (te same filtry = ten sam adres). */
const normUrl = (pathname: string, search: string) => {
  const sp = new URLSearchParams(search)
  sp.sort()
  const s = sp.toString()
  return s ? `${pathname}?${s}` : pathname
}

const rowEl = (id: string) => document.querySelector(`[data-row-id="${CSS.escape(id)}"]`) as HTMLElement | null

/** Wywołaj tuż przed przejściem do faktury (kliknięcie wiersza). */
export function rememberListScroll(key: string, rowId?: string) {
  try {
    const main = scroller()
    const top = main ? main.getBoundingClientRect().top : 0
    const row = rowId ? rowEl(rowId) : null
    const saved: Saved = {
      y: main ? main.scrollTop : window.scrollY,
      url: normUrl(window.location.pathname, window.location.search),
      t: Date.now(),
      ...(row && rowId ? { row: rowId, rowTop: row.getBoundingClientRect().top - top } : {}),
    }
    sessionStorage.setItem(key, JSON.stringify(saved))
  } catch {}
}

/** Przywraca przewinięcie zapisane przez `rememberListScroll`, gdy lista jest gotowa (`ready`). */
export function useRestoreListScroll(key: string, ready: boolean) {
  useEffect(() => {
    if (!ready) return
    let saved: Saved | null = null
    try {
      saved = JSON.parse(sessionStorage.getItem(key) ?? 'null') as Saved | null
    } catch {}
    if (!saved || typeof saved.y !== 'number') return
    const drop = () => {
      try {
        sessionStorage.removeItem(key)
      } catch {}
    }
    // Inna lista (inne filtry) albo stary zapis: nie przewijamy
    if (saved.url !== normUrl(window.location.pathname, window.location.search) || Date.now() - saved.t > MAX_AGE_MS) {
      drop()
      return
    }
    // Zapis zostaje przez chwilę po powrocie: lista może wczytać się drugi raz (odświeżenie po KSeF,
    // doczytanie filtrów) i wtedy znowu ustawiamy ten sam wiersz. Ruch użytkownika kończy przywracanie.
    const now = Date.now()
    if (!saved.r) {
      saved.r = now
      try {
        sessionStorage.setItem(key, JSON.stringify(saved))
      } catch {}
    } else if (now - saved.r > RESTORE_WINDOW_MS) {
      drop()
      return
    }
    const s = saved
    // Ogólne przywracanie przewinięcia po „Wstecz” (lib/nav-back.ts) ustępuje dokładnemu wierszowi
    window.dispatchEvent(new Event(LIST_RESTORE_EVENT))
    let stop = false
    let frame = 0
    const start = performance.now()
    const cancel = () => {
      stop = true
      drop()
    }
    const events = ['wheel', 'touchstart', 'keydown', 'mousedown'] as const
    events.forEach(ev => window.addEventListener(ev, cancel, { passive: true }))
    const apply = () => {
      if (stop) return
      const main = scroller()
      let y = s.y
      const row = s.row ? rowEl(s.row) : null
      if (row && typeof s.rowTop === 'number') {
        const top = main ? main.getBoundingClientRect().top : 0
        const cur = main ? main.scrollTop : window.scrollY
        y = cur + (row.getBoundingClientRect().top - top) - s.rowTop
      }
      if (main) {
        if (Math.abs(main.scrollTop - y) > 1) main.scrollTop = y
      } else if (Math.abs(window.scrollY - y) > 1) window.scrollTo(0, y)
      // Pilnujemy pozycji przez chwilę: karty nad listą mogą się jeszcze doczytać
      if (performance.now() - start < KEEP_MS) frame = requestAnimationFrame(apply)
    }
    frame = requestAnimationFrame(apply)
    return () => {
      stop = true
      cancelAnimationFrame(frame)
      events.forEach(ev => window.removeEventListener(ev, cancel))
    }
  }, [key, ready])
}

/** Otwarcie w nowej karcie: Ctrl/Cmd/Shift + klik albo środkowy przycisk myszy. */
export const wantsNewTab = (e: { ctrlKey: boolean; metaKey: boolean; shiftKey: boolean; button?: number }) =>
  e.ctrlKey || e.metaKey || e.shiftKey || e.button === 1

/**
 * Wiersz listy jako link: zwykłe kliknięcie robi to, co dotąd (onOpen), a Ctrl/Cmd+klik
 * i środkowy przycisk otwierają adres w nowej karcie. Prawy przycisk na numerze faktury
 * daje menu przeglądarki „Otwórz w nowej karcie” (numer jest zwykłym linkiem `<a href>`).
 */
const INTERACTIVE = 'button,input,select,textarea,label,a,[role="combobox"],[role="checkbox"],[role="menuitem"]'
const onControl = (e: MouseEvent) => !!(e.target as HTMLElement | null)?.closest?.(INTERACTIVE)

export function rowLinkHandlers(href: string | undefined, onOpen: () => void) {
  return {
    onClick: (e: MouseEvent) => {
      if (href && wantsNewTab(e) && !onControl(e)) {
        window.open(href, '_blank', 'noopener')
        return
      }
      onOpen()
    },
    onAuxClick: (e: MouseEvent) => {
      if (!href || e.button !== 1 || onControl(e)) return
      e.preventDefault()
      window.open(href, '_blank', 'noopener')
    },
  }
}

/**
 * Props dla `<a href>` w wierszu: przeglądarka sama obsługuje prawy przycisk, Ctrl/Cmd+klik
 * i środkowy przycisk; zwykłe kliknięcie przejmuje wiersz (zapamiętuje przewinięcie).
 */
export const innerLinkProps = {
  onClick: (e: MouseEvent) => {
    if (wantsNewTab(e)) e.stopPropagation()
    else e.preventDefault()
  },
  onAuxClick: (e: MouseEvent) => e.stopPropagation(),
}

/** Parametry adresu z filtrami list faktur (sprzedaż i zakupy) – czyszczone przy zmianie zakładki. */
export const LIST_FILTER_PARAMS = [
  'm',
  'unpaid',
  'po_terminie',
  'p',
  'kat',
  'dost',
  'q',
  'st',
  'od',
  'do',
  'zr',
  'kto',
  'odrz',
  'zwrot',
  'zwrocone',
  'pryw',
  'zlec',
  'ksef',
  'bez_projektu',
] as const

/**
 * Aktualne parametry adresu. Zmiana zakładki zapisuje adres przez `history.replaceState`,
 * a `useSearchParams` widzi to dopiero w następnym renderze – lista zbudowana ze starych
 * parametrów zgubiłaby `tab=purchases` i „Wstecz” z faktury wracał na Sprzedaż.
 *
 * Przy wejściu z innego ekranu (np. „Otwórz faktury” na „Dziś”) pierwszy render widzi w `window`
 * jeszcze adres poprzedniego ekranu – wtedy liczą się parametry routera, inaczej lista gubiła filtr z linku.
 */
export function currentSearchParams(fallback: { toString(): string }, pathname?: string) {
  const here = typeof window !== 'undefined' && (!pathname || window.location.pathname === pathname)
  return new URLSearchParams(here ? window.location.search : fallback.toString())
}

/**
 * Adres listy z filtrami: zakładka zawsze w adresie, stare filtry (z innej zakładki) usunięte,
 * a potem tylko filtry tej listy.
 */
export function buildListSearch(
  base: { toString(): string },
  tab: string | undefined,
  filters: [string, string | false | null | undefined][],
  pathname?: string,
) {
  const sp = currentSearchParams(base, pathname)
  for (const k of LIST_FILTER_PARAMS) sp.delete(k)
  if (tab) sp.set('tab', tab)
  for (const [k, v] of filters) if (v) sp.set(k, v)
  return sp.toString()
}

/** Bieżący adres strony – cel strzałki „Wstecz” w otwartym dokumencie. */
export const hereHref = () =>
  typeof window === 'undefined' ? '' : `${window.location.pathname}${window.location.search}`

/** Dokleja `back=<bieżący adres>` do adresu dokumentu. */
export function withBack(href: string) {
  const here = hereHref()
  if (!here) return href
  const [path, hash] = href.split('#')
  const sp = new URLSearchParams(path.includes('?') ? path.slice(path.indexOf('?') + 1) : '')
  sp.set('back', here)
  return `${path.split('?')[0]}?${sp.toString()}${hash ? `#${hash}` : ''}`
}

/** Bezpieczny adres powrotu z `?back=` (tylko ścieżki w aplikacji). */
export const safeBack = (v: string | null | undefined) => (v && v.startsWith('/') && !v.startsWith('//') ? v : null)

/** Klucze zapisu przewinięcia list faktur (wspólne dla listy i kart nad nią). */
export const SCROLL_KEY_SALES = 'sales-list-scroll'
export const SCROLL_KEY_PURCHASES = 'ksef-list-scroll:Subject2'

/**
 * Link do dokumentu z karty nad listą (np. „Do opisania”): zwykłe kliknięcie zapamiętuje
 * przewinięcie i otwiera dokument z `?back=<ten adres>`, więc strzałka „Wstecz” wraca
 * do tej samej zakładki, filtrów i miejsca na ekranie. Ctrl/środkowy klik – nowa karta.
 */
export function useDocLink(scrollKey: string) {
  const router = useRouter()
  return (href: string) => ({
    href,
    onClick: (e: MouseEvent) => {
      if (wantsNewTab(e)) return
      e.preventDefault()
      rememberListScroll(scrollKey)
      router.push(withBack(href))
    },
  })
}

'use client'

import { useEffect, type MouseEvent } from 'react'

/**
 * Listy faktur: po powrocie z podglądu faktury lista wraca w to samo miejsce.
 *
 * Przy otwarciu faktury zapisujemy (sessionStorage): adres listy, przewinięcie oraz
 * pozycję klikniętego wiersza względem góry ekranu. Po powrocie, gdy lista się wczyta,
 * przewijamy tak, żeby ten wiersz był tam, gdzie był – nawet jeśli karty nad listą
 * wczytają się chwilę później. Przewinięcie kółkiem / dotykiem przerywa przywracanie.
 */

type Saved = { y: number; url: string; t: number; row?: string; rowTop?: number }

const MAX_AGE_MS = 60 * 60 * 1000
const KEEP_MS = 2000

const scroller = () => document.querySelector('main.dashboard-main') as HTMLElement | null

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
    drop()
    const s = saved
    let stop = false
    let frame = 0
    const start = performance.now()
    const cancel = () => {
      stop = true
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
export const LIST_FILTER_PARAMS = ['m', 'unpaid', 'p', 'kat', 'dost', 'q', 'st', 'od', 'do', 'zr', 'kto', 'odrz', 'zwrot', 'zwrocone', 'zlec', 'ksef', 'bez_projektu'] as const

'use client'

import { useEffect, useRef } from 'react'

/**
 * Listy faktur „na bieżąco”: bez ręcznego przeładowania strony.
 *
 * 1. Karta nad listą (np. „Sprawdzone, zatwierdź”) po akcji wysyła zdarzenie `notifyListChanged`
 *    z id faktur i miesiącem – lista przechodzi na ten miesiąc, wczytuje się i podświetla nowe wiersze.
 * 2. Powrót na kartę przeglądarki / okno – lista odświeża się po cichu (bez „Ładowanie…”).
 * 3. Co minutę, gdy karta jest widoczna – ciche odświeżenie (dokumenty z WhatsAppa i e-maila
 *    dochodzą w tle). Nowe wiersze krótko się podświetlają.
 * Ciche odświeżenie czeka, gdy ktoś coś wpisuje albo ma otwarte menu/okno, żeby nie gubić wyboru.
 */

export const PURCHASES_CHANGED = 'ksef-purchases-changed'
export const SALES_CHANGED = 'sales-invoices-changed'

export type ListChangedDetail = {
  /** id wierszy do podświetlenia (dla sprzedaży: `${source}-${id}`, jak data-row-id) */
  ids?: string[]
  /** miesiąc RRRR-MM, w którym są nowe wiersze */
  month?: string | null
}

export function notifyListChanged(event: string, detail: ListChangedDetail = {}) {
  if (typeof window === 'undefined') return
  window.dispatchEvent(new CustomEvent<ListChangedDetail>(event, { detail }))
}

const rowEl = (id: string) => document.querySelector(`[data-row-id="${CSS.escape(id)}"]`) as HTMLElement | null

/** Krótkie podświetlenie wierszy (zielone tło i obwódka). Czeka do ~4 s, aż wiersz się pojawi. */
export function flashRows(ids: string[], opts: { scroll?: boolean } = {}) {
  if (typeof window === 'undefined' || !ids.length) return
  const started = Date.now()
  const tick = () => {
    const els = ids.map(rowEl).filter((e): e is HTMLElement => !!e)
    if (!els.length) {
      if (Date.now() - started < 4000) setTimeout(tick, 150)
      return
    }
    if (opts.scroll) els[0].scrollIntoView({ block: 'center', behavior: 'smooth' })
    for (const el of els) {
      try {
        el.animate(
          [
            { backgroundColor: 'rgba(16, 185, 129, 0.32)', boxShadow: 'inset 0 0 0 2px rgba(16, 185, 129, 0.9)' },
            {
              backgroundColor: 'rgba(16, 185, 129, 0.22)',
              boxShadow: 'inset 0 0 0 2px rgba(16, 185, 129, 0.7)',
              offset: 0.6,
            },
            { backgroundColor: 'transparent', boxShadow: 'inset 0 0 0 2px transparent' },
          ],
          { duration: 4500, easing: 'ease-out' },
        )
      } catch {}
    }
  }
  tick()
}

/** Czy użytkownik właśnie coś robi na stronie (pisze, ma otwarte menu albo okno)? */
const userBusy = () => {
  const a = document.activeElement as HTMLElement | null
  if (a && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA' || a.tagName === 'SELECT' || a.isContentEditable))
    return true
  return !!document.querySelector('[role="menu"], [role="listbox"], [role="dialog"], [role="alertdialog"]')
}

const AUTO_MS = 60_000
const MIN_GAP_MS = 10_000

/**
 * Podłącza listę do odświeżania na bieżąco.
 * `refresh(silent)` – wczytaj listę ponownie (silent: bez wskaźnika ładowania i bez komunikatu o błędzie).
 * `onChanged` – zdarzenie z karty nad listą (domyślnie: zwykłe odświeżenie).
 */
export function useLiveList(opts: {
  refresh: (silent: boolean) => unknown
  event?: string
  onChanged?: (d: ListChangedDetail) => void
  enabled?: boolean
  intervalMs?: number
}) {
  const ref = useRef(opts)
  ref.current = opts
  const last = useRef(Date.now())
  const enabled = opts.enabled !== false
  const event = opts.event
  const intervalMs = opts.intervalMs ?? AUTO_MS

  useEffect(() => {
    if (!enabled) return
    const silent = (force = false) => {
      if (document.visibilityState !== 'visible') return
      if (!force && (Date.now() - last.current < MIN_GAP_MS || userBusy())) return
      last.current = Date.now()
      ref.current.refresh(true)
    }
    const onVisible = () => silent()
    const onEvent = (e: Event) => {
      last.current = Date.now()
      const d = ((e as CustomEvent<ListChangedDetail>).detail ?? {}) as ListChangedDetail
      if (ref.current.onChanged) ref.current.onChanged(d)
      else ref.current.refresh(false)
    }
    document.addEventListener('visibilitychange', onVisible)
    window.addEventListener('focus', onVisible)
    if (event) window.addEventListener(event, onEvent)
    const t = setInterval(() => silent(), intervalMs)
    return () => {
      document.removeEventListener('visibilitychange', onVisible)
      window.removeEventListener('focus', onVisible)
      if (event) window.removeEventListener(event, onEvent)
      clearInterval(t)
    }
  }, [enabled, event, intervalMs])
}

/** Ciche odświeżenie: zwraca id, których wcześniej nie było (do podświetlenia). */
export function newIds(before: string[], after: string[]) {
  const had = new Set(before)
  return after.filter(id => !had.has(id))
}

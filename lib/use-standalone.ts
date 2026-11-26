'use client'

import { useEffect, useState } from 'react'

/**
 * Czy strona działa jako zainstalowana aplikacja (PWA) bez paska przeglądarki.
 * W takim oknie nie ma przycisku „Wstecz”, więc program musi dać własny.
 * Tryb minimal-ui pomijamy celowo: tam przeglądarka sama pokazuje „Wstecz”.
 */
const QUERIES = [
  '(display-mode: standalone)',
  '(display-mode: fullscreen)',
  '(display-mode: window-controls-overlay)',
]

export function isStandaloneNow(): boolean {
  if (typeof window === 'undefined') return false
  if ((window.navigator as Navigator & { standalone?: boolean }).standalone === true) return true
  return QUERIES.some((q) => window.matchMedia?.(q).matches)
}

export function useStandalone(): boolean {
  const [standalone, setStandalone] = useState(false)
  useEffect(() => {
    const update = () => setStandalone(isStandaloneNow())
    update()
    const lists = QUERIES.map((q) => window.matchMedia?.(q)).filter(Boolean) as MediaQueryList[]
    lists.forEach((l) => l.addEventListener?.('change', update))
    return () => lists.forEach((l) => l.removeEventListener?.('change', update))
  }, [])
  return standalone
}

/** Czy jest dokąd wrócić w historii tego okna. */
export function canGoBack(): boolean {
  if (typeof window === 'undefined') return false
  const nav = (window as Window & { navigation?: { canGoBack?: boolean } }).navigation
  if (nav && typeof nav.canGoBack === 'boolean') return nav.canGoBack
  return window.history.length > 1
}

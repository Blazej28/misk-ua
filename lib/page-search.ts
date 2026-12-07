'use client'

import { useEffect, useRef, useState, useSyncExternalStore } from 'react'

/**
 * Wyszukiwarka w górnym pasku (lupa) połączona z listą na bieżącym ekranie.
 * Lista (np. faktury zakupu / sprzedaży) rejestruje się przez `usePageSearch` – wtedy
 * to, co wpiszesz w lupę u góry, filtruje tę listę (i odwrotnie: pole nad listą i lupa
 * pokazują ten sam tekst). Bez listy na ekranie lupa w pasku jest ukryta.
 */
type State = { placeholder: string | null; query: string; focusTick: number }

let state: State = { placeholder: null, query: '', focusTick: 0 }
const listeners = new Set<() => void>()
const set = (patch: Partial<State>) => {
  state = { ...state, ...patch }
  listeners.forEach(l => l())
}
const subscribe = (l: () => void) => {
  listeners.add(l)
  return () => listeners.delete(l)
}
const snap = () => state
const serverSnap = () => state

export const setPageSearchQuery = (query: string) => set({ query })
/** Lupa na telefonie: przewiń do pola wyszukiwania listy i ustaw w nim kursor. */
export const focusPageSearch = () => set({ focusTick: state.focusTick + 1 })

/** Stan wyszukiwarki dla górnego paska. */
export function usePageSearchState() {
  return useSyncExternalStore(subscribe, snap, serverSnap)
}

/**
 * Dla listy: rejestruje listę jako cel lupy i zwraca [tekst, ustaw tekst, tekst po 300 ms bez pisania].
 * Pobieranie danych opieraj na trzecim elemencie – nie odpytuje serwera przy każdej literze.
 */
export function usePageSearch(placeholder: string, onFocusRequest?: () => void, initialQuery?: string) {
  const s = useSyncExternalStore(subscribe, snap, serverSnap)
  // Tekst z adresu listy (np. powrót z podglądu faktury) – tylko przy pierwszym wejściu
  const initial = useRef(initialQuery ?? '')
  useEffect(() => {
    set({ placeholder, query: initial.current })
    initial.current = ''
    return () => set({ placeholder: null, query: '' })
  }, [placeholder])
  const [debounced, setDebounced] = useState(initialQuery ?? s.query)
  const skipFirst = useRef(!!initialQuery)
  useEffect(() => {
    if (skipFirst.current) {
      skipFirst.current = false
      return
    }
    const t = setTimeout(() => setDebounced(s.query), s.query ? 300 : 0)
    return () => clearTimeout(t)
  }, [s.query])
  const tick = s.focusTick
  const seenTick = useRef(tick)
  useEffect(() => {
    if (tick === seenTick.current) return
    seenTick.current = tick
    onFocusRequest?.()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tick])
  return [s.query, setPageSearchQuery, debounced.trim()] as const
}

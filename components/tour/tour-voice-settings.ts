'use client'

import { useSyncExternalStore } from 'react'

/** Ustawienia prowadzenia przez MiSKę, zapamiętane w tej przeglądarce. Domyślnie oba włączone. */
const KEYS = { voice: 'misk-samouczek-glos', guide: 'misk-samouczek-miska' } as const
export type TourPref = keyof typeof KEYS

const listeners = new Set<() => void>()
const memory: Partial<Record<TourPref, boolean>> = {}

function read(k: TourPref): boolean {
  if (memory[k] === undefined) {
    try {
      memory[k] = localStorage.getItem(KEYS[k]) !== '0'
    } catch {
      memory[k] = true
    }
  }
  return memory[k] ?? true
}

export function setTourPref(k: TourPref, on: boolean) {
  memory[k] = on
  try {
    localStorage.setItem(KEYS[k], on ? '1' : '0')
  } catch {
    /* tryb prywatny – ustawienie działa do zamknięcia karty */
  }
  listeners.forEach(l => l())
}

const subscribe = (l: () => void) => {
  listeners.add(l)
  return () => {
    listeners.delete(l)
  }
}

export function useTourPref(k: TourPref): boolean {
  return useSyncExternalStore(
    subscribe,
    () => read(k),
    () => true,
  )
}

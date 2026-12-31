'use client'

import { useSyncExternalStore } from 'react'
import { parseSeasonMode, resolveSeason, type SeasonMode, type SeasonTheme } from '@/lib/season-theme'

// ── Stan w przeglądarce: tryb z serwera, zapamiętany w localStorage, żeby dekoracje nie mrugały ──

const LS_KEY = 'misk-season-mode'
let mode: SeasonMode | null = null
let fetched = false
const listeners = new Set<() => void>()

function currentMode(): SeasonMode {
  if (mode === null) {
    try {
      mode = parseSeasonMode(window.localStorage.getItem(LS_KEY))
    } catch {
      mode = 'auto'
    }
  }
  return mode
}

/** Ustawia tryb w tej karcie (np. zaraz po zapisaniu w panelu superadmina). */
export function setSeasonModeLocal(next: SeasonMode) {
  mode = next
  try {
    window.localStorage.setItem(LS_KEY, next)
  } catch {
    /* tryb prywatny przeglądarki */
  }
  listeners.forEach(l => l())
}

function subscribe(cb: () => void) {
  listeners.add(cb)
  if (!fetched) {
    fetched = true
    fetch('/api/public/season-theme')
      .then(r => (r.ok ? r.json() : null))
      .then(d => {
        if (d && typeof d.mode === 'string') setSeasonModeLocal(parseSeasonMode(d.mode))
      })
      .catch(() => {})
  }
  return () => {
    listeners.delete(cb)
  }
}

/** Aktywny motyw sezonowy albo null. Serwer zawsze widzi null – przeglądarka sprawdza po załadowaniu. */
export function useSeasonTheme(): SeasonTheme | null {
  return useSyncExternalStore(
    subscribe,
    () => resolveSeason(currentMode()),
    () => null,
  )
}

/** Wybrany tryb (dla panelu superadmina). */
export function useSeasonMode(): SeasonMode | null {
  return useSyncExternalStore(subscribe, currentMode, () => null)
}

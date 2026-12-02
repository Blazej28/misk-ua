'use client'

import { useCallback, useEffect, useState } from 'react'

/**
 * Wersja panelu księgowej: '2' = Panel 2.0 (beta, 5 zakładek w firmie), '1' = dotychczasowe menu.
 * Wybór zapamiętany w przeglądarce; domyślnie 2.0. Panel 1.0 zostaje dostępny jednym kliknięciem.
 */
export type PanelVersion = '1' | '2'
/** Panel 1.0 tymczasowo schowany (decyzja z 2.12.2026): bez przycisku powrotu, każdy ma 2.0. Kod 1.0 zostaje – true przywraca wybór. */
export const PANEL_V1_AVAILABLE = false
const KEY = 'accountant_panel_version'
const EVENT = 'panel-version-change'

// Ostatni wybór w tej karcie (gdy przeglądarka nie pozwala zapisać, np. okno prywatne)
let memory: PanelVersion | null = null

function read(): PanelVersion {
  if (!PANEL_V1_AVAILABLE) return '2'
  if (memory) return memory
  try {
    return window.localStorage.getItem(KEY) === '1' ? '1' : '2'
  } catch {
    return '2'
  }
}

export function usePanelVersion(): [PanelVersion, (v: PanelVersion) => void] {
  const [version, setVersionState] = useState<PanelVersion>('2')
  useEffect(() => {
    setVersionState(read())
    const sync = () => setVersionState(read())
    window.addEventListener(EVENT, sync)
    // Zmiana w innej karcie: liczy się to, co zapisane w przeglądarce
    const fromOtherTab = () => {
      memory = null
      sync()
    }
    window.addEventListener('storage', fromOtherTab)
    return () => {
      window.removeEventListener(EVENT, sync)
      window.removeEventListener('storage', fromOtherTab)
    }
  }, [])
  const setVersion = useCallback((v: PanelVersion) => {
    memory = v
    try {
      window.localStorage.setItem(KEY, v)
    } catch {
      /* prywatne okno: wybór działa do odświeżenia strony */
    }
    setVersionState(v)
    window.dispatchEvent(new Event(EVENT))
  }, [])
  return [version, setVersion]
}

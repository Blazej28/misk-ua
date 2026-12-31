'use client'

import { useSyncExternalStore } from 'react'
import { DEFAULT_LAYOUT, normalizeLayout, type CalLayout, type CalSide } from '@/lib/cal-panel/core'

/**
 * Układ panelu kalendarza: jeden stan dla panelu i przycisku w nagłówku.
 * Od razu z localStorage (bez mignięcia), potem z konta osoby (ten sam układ na każdym urządzeniu); zmiany zapisują się na koncie.
 */
const LS_KEY = 'misk:calendar-panel'
/** quiet = nowy układ: panel „na wierzchu” startuje zwinięty (nie zasłania ekranu); ustawienia osoby się nie zmieniają */
type State = { layout: CalLayout; sheetOpen: boolean; lastSide: Exclude<CalSide, 'hidden'>; quiet: boolean }

let state: State = { layout: DEFAULT_LAYOUT, sheetOpen: false, lastSide: 'right', quiet: false }
let started = false
/** Osoba zmieniła układ, zanim przyszedł zapis z konta – spóźniona odpowiedź nie może cofnąć zmiany. */
let changed = false
let saveTimer: ReturnType<typeof setTimeout> | null = null
const listeners = new Set<() => void>()
const emit = () => listeners.forEach(l => l())

function start() {
  if (started || typeof window === 'undefined') return
  started = true
  try {
    const raw = window.localStorage.getItem(LS_KEY)
    if (raw) {
      const layout = normalizeLayout(JSON.parse(raw))
      state = { ...state, layout, lastSide: layout.side === 'hidden' ? state.lastSide : layout.side }
    }
  } catch {
    /* zły zapis – zostaje domyślny */
  }
  fetch('/api/kalendarz-panel?layout_only=1', { cache: 'no-store' })
    .then(r => (r.ok ? r.json() : null))
    .then(j => {
      if (!j?.layout || changed) return
      const layout = normalizeLayout(j.layout)
      state = { ...state, layout, lastSide: layout.side === 'hidden' ? state.lastSide : layout.side }
      try {
        window.localStorage.setItem(LS_KEY, JSON.stringify(layout))
      } catch {
        /* prywatny tryb przeglądarki */
      }
      emit()
    })
    .catch(() => undefined)
}

function subscribe(l: () => void) {
  start()
  listeners.add(l)
  return () => listeners.delete(l)
}
const getSnapshot = () => state
const getServerSnapshot = () => state

export function useCalPanel(): State {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot)
}

export function setCalLayout(next: CalLayout | ((l: CalLayout) => CalLayout)) {
  changed = true
  const layout = normalizeLayout(typeof next === 'function' ? next(state.layout) : next)
  state = { ...state, layout, lastSide: layout.side === 'hidden' ? state.lastSide : layout.side, quiet: false }
  try {
    window.localStorage.setItem(LS_KEY, JSON.stringify(layout))
  } catch {
    /* prywatny tryb przeglądarki */
  }
  emit()
  if (saveTimer) clearTimeout(saveTimer)
  saveTimer = setTimeout(() => {
    fetch('/api/kalendarz-panel', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ layout }),
    }).catch(() => undefined)
  }, 700)
}

let quieted = false
/** Raz po otwarciu programu; pierwsze kliknięcie kalendarza pokazuje panel jak zwykle. */
export function startCalPanelQuiet() {
  if (quieted) return
  quieted = true
  state = { ...state, quiet: true }
  emit()
}

export function setCalSheet(open: boolean) {
  state = { ...state, sheetOpen: open }
  emit()
}

/** Przycisk w nagłówku: na szerokim ekranie pokazuje/chowa panel z boku, na węższym otwiera go jako wysuwane okno. */
export function toggleCalPanel(wide: boolean) {
  if (!wide) return setCalSheet(!state.sheetOpen)
  const l = state.layout
  if (state.quiet && l.side !== 'hidden' && l.mode === 'overlay' && !l.pinned) setCalLayout({ ...l, collapsed: false })
  else if (l.side === 'hidden') setCalLayout({ ...l, side: state.lastSide, collapsed: false })
  else if (l.collapsed) setCalLayout({ ...l, collapsed: false })
  else setCalLayout({ ...l, side: 'hidden' })
}

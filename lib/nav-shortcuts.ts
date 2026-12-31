'use client'

import { useEffect, useSyncExternalStore } from 'react'

/**
 * Skróty do ulubionych kart w górnym pasku: 4 miejsca, każde puste („+”) albo z adresem karty.
 * Zapis przy użytkowniku (kolumna users.nav_shortcuts), więc te same skróty są na telefonie i komputerze.
 * localStorage tylko przyspiesza pierwsze wyświetlenie.
 */
import { SHORTCUT_SLOTS, sanitizeShortcuts, type NavShortcut } from './nav-shortcuts-core'

export { SHORTCUT_SLOTS, sanitizeShortcuts, type NavShortcut }

const empty = (): NavShortcut[] => Array.from({ length: SHORTCUT_SLOTS }, () => null)

let userId: string | null = null
let shortcuts: NavShortcut[] = empty()
const listeners = new Set<() => void>()
const emit = () => listeners.forEach(l => l())
const cacheKey = (uid: string) => `nav-shortcuts:${uid}`

function load(uid: string) {
  if (uid === userId) return
  userId = uid
  try {
    const cached = localStorage.getItem(cacheKey(uid))
    shortcuts = cached ? sanitizeShortcuts(JSON.parse(cached)) : empty()
  } catch {
    shortcuts = empty()
  }
  emit()
  fetch(`/api/user/shortcuts?userId=${encodeURIComponent(uid)}`, { cache: 'no-store' })
    .then(r => (r.ok ? r.json() : null))
    .then(d => {
      if (uid !== userId || !d?.shortcuts) return
      shortcuts = sanitizeShortcuts(d.shortcuts)
      try {
        localStorage.setItem(cacheKey(uid), JSON.stringify(shortcuts))
      } catch {
        /* brak miejsca */
      }
      emit()
    })
    .catch(() => {
      /* brak sieci: zostaje kopia z przeglądarki */
    })
}

/** Ustawia (albo czyści, gdy null) skrót w miejscu `slot` i zapisuje na serwerze. */
export function setShortcut(slot: number, value: NavShortcut) {
  if (!userId || slot < 0 || slot >= SHORTCUT_SLOTS) return
  const next = [...shortcuts]
  next[slot] = value
  shortcuts = sanitizeShortcuts(next)
  const uid = userId
  try {
    localStorage.setItem(cacheKey(uid), JSON.stringify(shortcuts))
  } catch {
    /* brak miejsca */
  }
  emit()
  fetch('/api/user/shortcuts', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ userId: uid, shortcuts }),
  }).catch(() => {
    /* zapisze się przy następnej zmianie */
  })
}

const subscribe = (l: () => void) => {
  listeners.add(l)
  return () => listeners.delete(l)
}
const serverSnapshot = empty()

export function useNavShortcuts(uid: string | null | undefined): NavShortcut[] {
  useEffect(() => {
    if (uid) load(uid)
  }, [uid])
  return useSyncExternalStore(
    subscribe,
    () => shortcuts,
    () => serverSnapshot,
  )
}

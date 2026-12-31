'use client'

/**
 * Pamięć modułów (poza React) z danymi zalogowanej osoby: po wylogowaniu musi być pusta, bo w tej samej karcie może się
 * zalogować ktoś inny (audyt 360, SEC-20). Moduł z taką pamięcią zgłasza tu swoje czyszczenie.
 */
const cleaners = new Set<() => void>()

export function onSessionReset(clean: () => void) {
  cleaners.add(clean)
}

/** Dane konta w pamięci przeglądarki, które nie są ustawieniem urządzenia. */
const ACCOUNT_KEYS = ['superksiegowa_data', 'misk:offline-company']

export function resetSessionMemory() {
  for (const clean of cleaners) clean()
  try {
    for (const k of ACCOUNT_KEYS) window.localStorage.removeItem(k)
  } catch {
    /* prywatne okno */
  }
}

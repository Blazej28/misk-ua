'use client'

import { useCallback, useRef } from 'react'

/** Bilety wczytywania: ważny jest tylko ostatni bilet dla kontekstu, który jest teraz na ekranie. */
export function createLoadTickets(current: () => string) {
  let seq = 0
  return (key: string): (() => boolean) => {
    // Wczytanie zlecone jeszcze dla poprzedniej firmy (np. po zapisie) nie unieważnia wczytywania bieżącej
    if (key !== current()) return () => false
    const mine = ++seq
    return () => mine === seq && key === current()
  }
}

/**
 * Ekran z formularzem firmy: odpowiedź dla poprzedniej firmy (albo roku) nie może trafić na ekran bieżącej, bo „Zapisz”
 * wysłałoby ustawienia firmy A do firmy B (audyt 360, SEC-18). Użycie w load():
 *   const isCurrent = ticket(key); …await…; if (!isCurrent()) return
 */
export function useLoadTicket(key: string) {
  const now = useRef(key)
  now.current = key
  const tickets = useRef<ReturnType<typeof createLoadTickets> | null>(null)
  tickets.current ??= createLoadTickets(() => now.current)
  return useCallback((k: string) => tickets.current!(k), [])
}

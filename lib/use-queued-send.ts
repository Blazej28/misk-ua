'use client'

import { useEffect, useRef, useState } from 'react'

/** Dokleja kolejne pytanie do kolejki (każde w nowej linii). */
export function appendQueued(prev: string | null, text: string): string | null {
  const q = text.trim()
  if (!q) return prev
  return prev ? `${prev}\n${q}` : q
}

/**
 * Enter w czacie MiSKI wysyła zawsze, także gdy MiSKA jeszcze odpowiada:
 * wtedy pytanie czeka w kolejce i wysyła się samo, gdy odpowiedź dojdzie.
 * `send` to zwykła funkcja wysyłania z komponentu (może być zdefiniowana później, bierzemy najświeższą).
 */
export function useQueuedSend(busy: boolean, send: (text: string) => void) {
  const [queued, setQueued] = useState<string | null>(null)
  const sendRef = useRef(send)
  sendRef.current = send

  useEffect(() => {
    if (busy || !queued) return
    setQueued(null)
    sendRef.current(queued)
  }, [busy, queued])

  /** Gdy MiSKA pracuje: odkłada pytanie i zwraca true (pole można wyczyścić). Inaczej false. */
  const queueIfBusy = (text: string): boolean => {
    if (!busy || !text.trim()) return false
    setQueued(prev => appendQueued(prev, text))
    return true
  }

  return { queued, queueIfBusy, clearQueued: () => setQueued(null) }
}

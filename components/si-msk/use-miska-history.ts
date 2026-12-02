'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { HISTORY_MAX_MESSAGES, HISTORY_TTL_MS } from '@/lib/si-msk/chat-history-core'

/** Wiadomość czatu MiSKI w przeglądarce; „at” dopisuje hook przy dodaniu wiadomości. */
export interface MiskaHistoryMessage {
  role: 'user' | 'assistant'
  content: string
  at?: string
  answerId?: string | null
  offerId?: string
  error?: boolean
}

/** Wiadomości z ostatnich 24 h bez błędów – to idzie do MiSKI jako kontekst rozmowy. */
export function recentForModel<T extends MiskaHistoryMessage>(messages: T[], now = Date.now()): T[] {
  return messages.filter(m => !m.error && (!m.at || now - Date.parse(m.at) <= HISTORY_TTL_MS))
}

/**
 * Historia rozmowy z MiSKĄ trzymana na serwerze przez 24 h (dla osoby i firmy).
 * Wczytuje się przy wejściu (i przez reload(), np. po otwarciu okienka), zapisuje po każdej zmianie,
 * clear() to „Nowa rozmowa”. Gdy serwer nie odpowie, czat działa dalej jak dotąd (bez pamięci).
 */
export function useMiskaHistory<T extends MiskaHistoryMessage>(companyId: string | null | undefined, enabled = true) {
  const [messages, setRaw] = useState<T[]>([])
  const loadedFor = useRef<string | null>(null)
  const dirty = useRef(false)
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  const load = useCallback(
    (cid: string) => {
      fetch(`/api/si-msk/history?companyId=${encodeURIComponent(cid)}`, { cache: 'no-store' })
        .then(r => (r.ok ? r.json() : null))
        .then(d => {
          // nie nadpisujemy rozmowy, którą użytkownik zdążył zacząć w trakcie wczytywania
          if (loadedFor.current !== cid || dirty.current || !d || !Array.isArray(d.messages)) return
          setRaw(d.messages as T[])
        })
        .catch(() => {})
    },
    [],
  )

  useEffect(() => {
    setRaw([])
    dirty.current = false
    loadedFor.current = companyId && enabled ? companyId : null
    if (companyId && enabled) load(companyId)
  }, [companyId, enabled, load])

  const save = useCallback((cid: string, list: T[]) => {
    if (saveTimer.current) clearTimeout(saveTimer.current)
    saveTimer.current = setTimeout(() => {
      saveTimer.current = null
      const payload = list.filter(m => !m.error).slice(-HISTORY_MAX_MESSAGES)
      fetch('/api/si-msk/history', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ companyId: cid, messages: payload }),
        keepalive: true,
      })
        .catch(() => {})
        .finally(() => {
          if (!saveTimer.current) dirty.current = false
        })
    }, 300)
  }, [])

  /** Ustawia rozmowę (nowe wiadomości dostają czas) i zapisuje ją na serwerze. */
  const setMessages = useCallback(
    (list: T[]) => {
      const now = new Date().toISOString()
      const stamped = list.map(m => (m.at ? m : { ...m, at: now }))
      setRaw(stamped)
      const cid = loadedFor.current
      if (!cid) return
      dirty.current = true
      save(cid, stamped)
    },
    [save],
  )

  /** „Nowa rozmowa”: czyści okno i historię na serwerze. */
  const clear = useCallback(() => {
    setRaw([])
    const cid = loadedFor.current
    if (!cid) return
    if (saveTimer.current) clearTimeout(saveTimer.current)
    saveTimer.current = null
    dirty.current = false
    fetch(`/api/si-msk/history?companyId=${encodeURIComponent(cid)}`, { method: 'DELETE' }).catch(() => {})
  }, [])

  /** Ponowne wczytanie (np. po otwarciu okienka, gdy rozmowa toczyła się na stronie MiSKA). */
  const reload = useCallback(() => {
    const cid = loadedFor.current
    if (cid && !dirty.current) load(cid)
  }, [load])

  return { messages, setMessages, clear, reload }
}

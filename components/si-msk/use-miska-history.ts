'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { HISTORY_MAX_MESSAGES, HISTORY_TTL_MS } from '@/lib/si-msk/chat-history-core'

/** Wiadomość czatu MiSKi w przeglądarce; „at” dopisuje hook przy dodaniu wiadomości. */
export interface MiskaHistoryMessage {
  role: 'user' | 'assistant'
  content: string
  at?: string
  answerId?: string | null
  offerId?: string
  error?: boolean
}

/** Wiadomości z ostatnich 24 h bez błędów – to idzie do MiSKi jako kontekst rozmowy. */
export function recentForModel<T extends MiskaHistoryMessage>(messages: T[], now = Date.now()): T[] {
  return messages.filter(m => !m.error && (!m.at || now - Date.parse(m.at) <= HISTORY_TTL_MS))
}

/**
 * Odpowiedź przyszła po zmianie firmy: lista należy do tamtej rozmowy tylko wtedy, gdy ją przedłuża. Każda inna (np.
 * złożona z wiadomości bieżącej firmy) przepada, żeby treść jednej firmy nie trafiła do historii drugiej (audyt SEC-21).
 */
export function continuesHistory(known: MiskaHistoryMessage[] | undefined, list: MiskaHistoryMessage[]): boolean {
  return (
    !!known?.length &&
    list.length > known.length &&
    known.every((m, i) => m.role === list[i].role && m.content === list[i].content)
  )
}

async function putHistory(cid: string, list: MiskaHistoryMessage[]) {
  await fetch('/api/si-msk/history', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ companyId: cid, messages: list.filter(m => !m.error).slice(-HISTORY_MAX_MESSAGES) }),
    keepalive: true,
  }).catch(() => {})
}

/**
 * Historia rozmowy z MiSKą trzymana na serwerze przez 24 h (dla osoby i firmy).
 * Wczytuje się przy wejściu (i przez reload(), np. po otwarciu okienka), zapisuje po każdej zmianie,
 * clear() to „Nowa rozmowa”. Gdy serwer nie odpowie, czat działa dalej jak dotąd (bez pamięci).
 */
export function useMiskaHistory<T extends MiskaHistoryMessage>(companyId: string | null | undefined, enabled = true) {
  const [messages, setRaw] = useState<T[]>([])
  const loadedFor = useRef<string | null>(null)
  const dirty = useRef(false)
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  /** Ostatnia lista każdej firmy (dla odpowiedzi, która przyszła po zmianie firmy) */
  const lists = useRef(new Map<string, T[]>())

  const load = useCallback((cid: string) => {
    fetch(`/api/si-msk/history?companyId=${encodeURIComponent(cid)}`, { cache: 'no-store' })
      .then(r => (r.ok ? r.json() : null))
      .then(d => {
        // nie nadpisujemy rozmowy, którą użytkownik zdążył zacząć w trakcie wczytywania
        if (loadedFor.current !== cid || dirty.current || !d || !Array.isArray(d.messages)) return
        setRaw(d.messages as T[])
      })
      .catch(() => {})
  }, [])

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
      void putHistory(cid, list).finally(() => {
        if (!saveTimer.current) dirty.current = false
      })
    }, 300)
  }, [])

  /** Ustawia rozmowę firmy z chwili wywołania (nowe wiadomości dostają czas) i zapisuje ją na serwerze. */
  const setMessages = useCallback(
    (list: T[]) => {
      const now = new Date().toISOString()
      const stamped = list.map(m => (m.at ? m : { ...m, at: now }))
      const cid = loadedFor.current
      if (companyId && cid && cid !== companyId) {
        if (continuesHistory(lists.current.get(companyId), stamped)) {
          lists.current.set(companyId, stamped)
          void putHistory(companyId, stamped)
        }
        return
      }
      setRaw(stamped)
      if (!cid) return
      lists.current.set(cid, stamped)
      dirty.current = true
      save(cid, stamped)
    },
    [save, companyId],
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

  /** Ponowne wczytanie (np. po otwarciu okienka, gdy rozmowa toczyła się na stronie MiSKa). */
  const reload = useCallback(() => {
    const cid = loadedFor.current
    if (cid && !dirty.current) load(cid)
  }, [load])

  return { messages, setMessages, clear, reload }
}

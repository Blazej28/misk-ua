'use client'

import { useEffect, useSyncExternalStore } from 'react'

/**
 * Wspólny licznik nieprzeczytanych wiadomości i dokumentów do podpisu (menu boczne + ikona w nagłówku).
 * Jedno odpytywanie serwera na kartę przeglądarki, niezależnie od liczby miejsc, które pokazują licznik.
 */
export interface UnreadCounts {
  unread: number
  to_sign: number
}

export const UNREAD_POLL_MS = 20_000

let companyId: string | null = null
let counts: UnreadCounts | null = null
let inflight: { cid: string; run: Promise<void> } | null = null
let users = 0
let timer: ReturnType<typeof setInterval> | null = null
const listeners = new Set<() => void>()

const emit = () => listeners.forEach(l => l())

/** Pobiera liczniki od razu (np. po otwarciu rozmowy albo wysłaniu wiadomości). */
export function refreshUnreadMessages(): Promise<void> {
  const cid = companyId
  if (!cid) return Promise.resolve()
  // Trwające zapytanie poprzedniej firmy nie blokuje licznika bieżącej
  if (inflight?.cid === cid) return inflight.run
  const mine: { cid: string; run: Promise<void> } = { cid, run: Promise.resolve() }
  inflight = mine
  mine.run = (async () => {
    try {
      const r = await fetch(`/api/messages/unread?companyId=${encodeURIComponent(cid)}`, { cache: 'no-store' })
      const d = r.ok ? await r.json() : null
      if (d && cid === companyId) {
        counts = { unread: Number(d.unread) || 0, to_sign: Number(d.to_sign) || 0 }
        emit()
      }
    } catch {
      // brak sieci – zostaje poprzedni stan
    } finally {
      if (inflight === mine) inflight = null
    }
  })()
  return mine.run
}

function setCompany(cid: string | null) {
  if (cid === companyId) return
  companyId = cid
  counts = null
  emit()
  refreshUnreadMessages()
}

const onFocus = () => refreshUnreadMessages()
const onVisible = () => {
  if (document.visibilityState === 'visible') refreshUnreadMessages()
}

function start() {
  // odpytujemy też w tle, żeby tytuł karty „(1) …” pokazał nową wiadomość bez wracania do aplikacji
  // karta w tle: co 3. raz (co minutę) – nowa wiadomość i tak przychodzi od razu przez powiadomienie push
  let tick = 0
  timer = setInterval(() => {
    tick++
    if (document.visibilityState === 'visible' || tick % 3 === 0) refreshUnreadMessages()
  }, UNREAD_POLL_MS)
  window.addEventListener('focus', onFocus)
  document.addEventListener('visibilitychange', onVisible)
}

function stop() {
  if (timer) clearInterval(timer)
  timer = null
  window.removeEventListener('focus', onFocus)
  document.removeEventListener('visibilitychange', onVisible)
}

function subscribe(l: () => void) {
  listeners.add(l)
  return () => {
    listeners.delete(l)
  }
}

/** Liczniki dla wybranej firmy; null, dopóki serwer nie odpowie. */
export function useUnreadMessages(cid: string | null | undefined): UnreadCounts | null {
  useEffect(() => {
    users++
    if (users === 1) start()
    return () => {
      users--
      if (users === 0) stop()
    }
  }, [])
  useEffect(() => {
    setCompany(cid ?? null)
  }, [cid])
  return useSyncExternalStore(
    subscribe,
    () => (companyId === (cid ?? null) ? counts : null),
    () => null,
  )
}

/** Ile nowych rzeczy przybyło od poprzedniego odczytu (do powiadomienia „przyszła nowa wiadomość”). */
export function newSince(prev: UnreadCounts | null, next: UnreadCounts | null): { messages: number; toSign: number } {
  if (!prev || !next) return { messages: 0, toSign: 0 }
  return { messages: Math.max(0, next.unread - prev.unread), toSign: Math.max(0, next.to_sign - prev.to_sign) }
}

/** Tytuł karty z licznikiem, np. „(3) Moja Super Księgowa”. */
export function titleWithCount(title: string, n: number): string {
  const base = title.replace(/^\(\d+\+?\)\s*/, '')
  return n > 0 ? `(${n > 99 ? '99+' : n}) ${base}` : base
}

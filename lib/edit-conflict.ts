'use client'

import { toast } from 'sonner'
import { parseConflict } from '@/lib/activity-log/core'
import { AL_T } from '@/lib/activity-log/texts'

/**
 * „Ktoś zmienił to w międzyczasie”: formularz zapamiętuje chwilę otwarcia rekordu i wysyła ją przy zapisie
 * (nagłówki x-misk-edit / x-misk-since). Gdy po tej chwili rekord zmieniła inna osoba, baza nie zapisuje
 * (MISK_CONFLICT), a tu pokazujemy wybór: „Zapisz mimo to” albo „Odśwież i zobacz”.
 */

/** Różnica zegara przeglądarki względem serwera (ustawia ją przycisk „Cofnij” po pierwszym pobraniu). */
let clockOffset = 0
export function setServerClock(serverIso: string | null | undefined) {
  const t = serverIso ? Date.parse(serverIso) : NaN
  if (Number.isFinite(t)) clockOffset = t - Date.now()
}
export const serverNowIso = () => new Date(Date.now() + clockOffset).toISOString()

export interface EditGuard {
  /** Nagłówki do zapisu tego rekordu */
  headers(): Record<string, string>
  /** Po „Zapisz mimo to” albo po ponownym wczytaniu: od teraz liczymy od nowa */
  reset(): void
}

export function createEditGuard(table: string, id: string, loadedAt?: string): EditGuard {
  let since = loadedAt ?? serverNowIso()
  let force = false
  return {
    headers: () => ({
      'x-misk-edit': `${table}:${id}`,
      'x-misk-since': since,
      ...(force ? { 'x-misk-force': '1' } : {}),
    }),
    reset: () => {
      since = serverNowIso()
      force = false
    },
  }
}

export function conflictText(message: string | null | undefined): string | null {
  const c = parseConflict(message)
  if (!c) return null
  const when = new Date(c.at).toLocaleTimeString(AL_T.dateLocale, {
    timeZone: AL_T.timeZone,
    hour: '2-digit',
    minute: '2-digit',
  })
  return `${AL_T.conflictTitle(c.who, when)} ${AL_T.conflictBody}`
}

/**
 * Pokazuje ostrzeżenie, gdy błąd to konflikt. Zwraca true, gdy tak (wtedy nie pokazuj zwykłego błędu).
 * onForce: zapisz ponownie (po guard.reset()); onReload: wczytaj świeże dane (domyślnie odświeża stronę).
 */
export function handleEditConflict(
  err: unknown,
  opts: { guard?: EditGuard; onForce: () => void; onReload?: () => void },
): boolean {
  const text = conflictText(err instanceof Error ? err.message : String(err ?? ''))
  if (!text) return false
  toast.warning(text, {
    duration: 60_000,
    action: {
      label: AL_T.conflictForce,
      onClick: () => {
        opts.guard?.reset()
        opts.onForce()
      },
    },
    cancel: {
      label: AL_T.conflictReload,
      onClick: () => (opts.onReload ? opts.onReload() : window.location.reload()),
    },
  })
  return true
}

'use client'

import { PRIVATE_ACCOUNT_ENABLED } from '@/lib/country/ua/pl-only'

import { useCallback, useEffect, useSyncExternalStore } from 'react'
import { onSessionReset } from '@/lib/session-reset'

export interface PersonalAccount {
  user_id: string
  first_name: string | null
  last_name: string | null
  tax_office: string | null
  created_at: string
}

export interface PersonalState {
  loaded: boolean
  ready: boolean
  account: PersonalAccount | null
  introSeen: boolean
  /** Pora przypomnieć o „Paragonach i gwarancjach” (co 7 dni, dopóki osoba tam nie zajrzy). */
  receiptsReminder: boolean
}

/** Wspólny stan konta prywatnego dla nagłówka, menu i okienka (jedno zapytanie na kartę przeglądarki). */
const EMPTY: PersonalState = {
  loaded: !PRIVATE_ACCOUNT_ENABLED,
  ready: false,
  account: null,
  introSeen: true,
  receiptsReminder: false,
}
let state: PersonalState = EMPTY
let inflight: Promise<void> | null = null
const subs = new Set<() => void>()
const emit = () => subs.forEach(f => f())
onSessionReset(() => {
  state = EMPTY
  inflight = null
  emit()
})

export function refreshPersonal(): Promise<void> {
  // MiSK Україна: konta prywatnego (polski PIT) nie ma, więc nie pytamy serwera i nie pokazujemy przełącznika
  if (!PRIVATE_ACCOUNT_ENABLED) return Promise.resolve()
  inflight ??= fetch('/api/konto-prywatne', { cache: 'no-store' })
    .then(r => (r.ok ? r.json() : null))
    .then(j => {
      state = j
        ? {
            loaded: true,
            ready: !!j.ready,
            account: j.account ?? null,
            introSeen: !!j.introSeen,
            receiptsReminder: !!j.receiptsReminder,
          }
        : { ...state, loaded: true }
      emit()
    })
    .catch(() => {
      state = { ...state, loaded: true }
      emit()
    })
    .finally(() => {
      inflight = null
    })
  return inflight
}

export function setPersonalState(patch: Partial<PersonalState>) {
  state = { ...state, ...patch }
  emit()
}

export function usePersonal() {
  const snap = useSyncExternalStore(
    cb => {
      subs.add(cb)
      return () => subs.delete(cb)
    },
    () => state,
    () => state,
  )
  useEffect(() => {
    if (!state.loaded) refreshPersonal()
  }, [])

  /** Zakłada konto prywatne (powtórne wywołanie niczego nie psuje). */
  const create = useCallback(async (names?: { first_name?: string; last_name?: string }) => {
    const res = await fetch('/api/konto-prywatne', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'create', ...names }),
    })
    const json = await res.json().catch(() => ({}))
    if (!res.ok) throw new Error(json.error || 'Nie udało się założyć konta prywatnego')
    setPersonalState({ account: json.account, introSeen: true, ready: true })
    return json.account as PersonalAccount
  }, [])

  const markIntroSeen = useCallback(async (choice: string) => {
    setPersonalState({ introSeen: true })
    await fetch('/api/konto-prywatne', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'intro_seen', choice }),
    }).catch(() => undefined)
  }, [])

  /** „shown” – pokazane, wróci za tydzień; „opened” – osoba była w przechowalni, więcej nie przypominamy. */
  const markReceipts = useCallback(async (what: 'shown' | 'opened') => {
    if (what === 'opened') setPersonalState({ receiptsReminder: false })
    await fetch('/api/konto-prywatne', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: `receipts_${what}` }),
    }).catch(() => undefined)
  }, [])

  return { ...snap, create, markIntroSeen, markReceipts }
}

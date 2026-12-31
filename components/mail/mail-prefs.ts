'use client'

import { useCallback, useEffect, useSyncExternalStore } from 'react'
import { DEFAULT_MAIL_PREFS, normalizeMailPrefs, type MailFolderPrefs, type MailPrefs } from '@/lib/mail/prefs'

const key = (userId: string | null | undefined) => `misk-mail-prefs:${userId ?? 'anon'}`

/**
 * Jeden wspólny stan układu na kartę przeglądarki (strona Poczty i lewe menu widzą to samo,
 * np. gwiazdkę przy folderze). Najpierw z przeglądarki (bez mignięcia), potem z konta.
 */
let current: { user: string | null; prefs: MailPrefs; dirty: boolean; fetched: boolean } = {
  user: null,
  prefs: DEFAULT_MAIL_PREFS,
  dirty: false,
  fetched: false,
}
const listeners = new Set<() => void>()
const emit = () => listeners.forEach(l => l())
const subscribe = (l: () => void) => {
  listeners.add(l)
  return () => {
    listeners.delete(l)
  }
}
let timer: ReturnType<typeof setTimeout> | null = null

function ensureUser(userId: string | null | undefined) {
  const u = userId ?? null
  if (current.user === u && current.fetched) return
  let prefs = DEFAULT_MAIL_PREFS
  try {
    const local = window.localStorage.getItem(key(u))
    if (local) prefs = normalizeMailPrefs(JSON.parse(local))
  } catch {
    /* brak dostępu do localStorage */
  }
  current = { user: u, prefs, dirty: false, fetched: true }
  emit()
  fetch('/api/poczta/prefs', { cache: 'no-store' })
    .then(r => (r.ok ? r.json() : null))
    .then(j => {
      if (current.user === u && j?.prefs && !current.dirty) {
        current = { ...current, prefs: normalizeMailPrefs(j.prefs) }
        emit()
      }
    })
    .catch(() => null)
}

export function useMailPrefs(userId: string | null | undefined) {
  useEffect(() => ensureUser(userId), [userId])
  const prefs = useSyncExternalStore(
    subscribe,
    () => current.prefs,
    () => DEFAULT_MAIL_PREFS,
  )

  const update = useCallback(
    (patch: Partial<MailPrefs> | ((p: MailPrefs) => Partial<MailPrefs>)) => {
      const cur = current.prefs
      const next = normalizeMailPrefs({ ...cur, ...(typeof patch === 'function' ? patch(cur) : patch) })
      current = { ...current, prefs: next, dirty: true }
      emit()
      try {
        window.localStorage.setItem(key(userId), JSON.stringify(next))
      } catch {
        /* pomijamy */
      }
      if (timer) clearTimeout(timer)
      timer = setTimeout(() => {
        fetch('/api/poczta/prefs', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ prefs: next }),
        }).catch(() => null)
      }, 800)
    },
    [userId],
  )

  const folderPrefs = useCallback(
    (accountId: string | null): MailFolderPrefs => (accountId && prefs.folders[accountId]) || { fav: [], hidden: [] },
    [prefs],
  )
  const updateFolders = useCallback(
    (accountId: string, fn: (f: MailFolderPrefs) => MailFolderPrefs) =>
      update(p => ({ folders: { ...p.folders, [accountId]: fn(p.folders[accountId] ?? { fav: [], hidden: [] }) } })),
    [update],
  )
  const reset = useCallback(() => update(p => ({ ...DEFAULT_MAIL_PREFS, folders: p.folders })), [update])

  return { prefs, update, folderPrefs, updateFolders, reset }
}

'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { DEFAULT_MAIL_PREFS, normalizeMailPrefs, type MailFolderPrefs, type MailPrefs } from '@/lib/mail/prefs'

const key = (userId: string | null | undefined) => `misk-mail-prefs:${userId ?? 'anon'}`

/**
 * Układ Poczty osoby: od razu z przeglądarki (bez mignięcia), potem z konta (/api/poczta/prefs),
 * każda zmiana zapisuje się w przeglądarce i – z opóźnieniem – na koncie.
 */
export function useMailPrefs(userId: string | null | undefined) {
  const [prefs, setPrefs] = useState<MailPrefs>(DEFAULT_MAIL_PREFS)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const dirty = useRef(false)

  useEffect(() => {
    try {
      const local = window.localStorage.getItem(key(userId))
      if (local) setPrefs(normalizeMailPrefs(JSON.parse(local)))
    } catch {
      /* brak dostępu do localStorage */
    }
    let alive = true
    fetch('/api/poczta/prefs', { cache: 'no-store' })
      .then(r => (r.ok ? r.json() : null))
      .then(j => {
        if (alive && j?.prefs && !dirty.current) setPrefs(normalizeMailPrefs(j.prefs))
      })
      .catch(() => null)
    return () => {
      alive = false
    }
  }, [userId])

  const update = useCallback(
    (patch: Partial<MailPrefs> | ((p: MailPrefs) => Partial<MailPrefs>)) => {
      dirty.current = true
      setPrefs(cur => {
        const next = normalizeMailPrefs({ ...cur, ...(typeof patch === 'function' ? patch(cur) : patch) })
        try {
          window.localStorage.setItem(key(userId), JSON.stringify(next))
        } catch {
          /* pomijamy */
        }
        if (timer.current) clearTimeout(timer.current)
        timer.current = setTimeout(() => {
          fetch('/api/poczta/prefs', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ prefs: next }) }).catch(() => null)
        }, 800)
        return next
      })
    },
    [userId],
  )

  const folderPrefs = useCallback((accountId: string | null): MailFolderPrefs => (accountId && prefs.folders[accountId]) || { fav: [], hidden: [] }, [prefs])
  const updateFolders = useCallback(
    (accountId: string, fn: (f: MailFolderPrefs) => MailFolderPrefs) =>
      update(p => ({ folders: { ...p.folders, [accountId]: fn(p.folders[accountId] ?? { fav: [], hidden: [] }) } })),
    [update],
  )
  const reset = useCallback(() => update(p => ({ ...DEFAULT_MAIL_PREFS, folders: p.folders })), [update])

  return { prefs, update, folderPrefs, updateFolders, reset }
}

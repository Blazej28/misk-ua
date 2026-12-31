'use client'

import { useSyncExternalStore } from 'react'
import type { MailAccountPublic, MailFolder } from '@/lib/mail/types'

/**
 * Wspólny stan Poczty dla strony (/poczta, /prywatne/poczta) i drzewka folderów w lewym menu:
 * lista skrzynek, foldery (z licznikami) i wybrana skrzynka + folder. Kliknięcie folderu w menu
 * zmienia wybór tutaj, a strona Poczty od razu go pokazuje (bez przeładowania).
 */
export type MailScope = 'company' | 'private'

/** Wirtualna skrzynka „Adres MiSK firmy” (maile przyjęte na …@pl.misk.work, bez IMAP). */
export const MISK_INBOX_ID = 'misk-inbox'
export interface MiskInboxInfo {
  address: string
  open: number
  canManage: boolean
}

export interface MailNavState {
  /** Firma (albo konto prywatne), której dotyczy stan – po zmianie firmy wszystko się czyści. */
  ctx: string | null
  /** null = jeszcze nie wczytane */
  accounts: MailAccountPublic[] | null
  folders: Record<string, MailFolder[]>
  accountId: string | null
  folder: string | null
  /** Adres MiSK firmy jako skrzynka (null = brak dostępu albo jeszcze nie wczytany). */
  misk: MiskInboxInfo | null
  /** Strona Poczty jest otwarta (to ona wczytuje dane; menu tylko je pokazuje). */
  live: boolean
}

const blank = (ctx: string | null = null): MailNavState => ({
  ctx,
  accounts: null,
  folders: {},
  accountId: null,
  folder: null,
  misk: null,
  live: false,
})
const states: Record<MailScope, MailNavState> = { company: blank(), private: blank() }
const listeners = new Set<() => void>()
const subscribe = (l: () => void) => {
  listeners.add(l)
  return () => {
    listeners.delete(l)
  }
}

export const getMailNav = (scope: MailScope) => states[scope]

export function setMailNav(
  scope: MailScope,
  patch: Partial<MailNavState> | ((s: MailNavState) => Partial<MailNavState>),
) {
  const cur = states[scope]
  const p = typeof patch === 'function' ? patch(cur) : patch
  if (!(Object.keys(p) as (keyof MailNavState)[]).some(k => p[k] !== cur[k])) return
  states[scope] = { ...cur, ...p }
  listeners.forEach(l => l())
}

/** Ustawia firmę stanu; inna firma = czysty stan (bez skrzynek poprzedniej). */
export function ensureMailCtx(scope: MailScope, ctx: string) {
  if (states[scope].ctx !== ctx) setMailNav(scope, { ...blank(ctx), live: states[scope].live })
}

export function setMailFolders(
  scope: MailScope,
  accountId: string,
  fn: MailFolder[] | ((cur: MailFolder[]) => MailFolder[]),
) {
  setMailNav(scope, s => {
    const cur = s.folders[accountId] ?? []
    const next = typeof fn === 'function' ? fn(cur) : fn
    return next === cur ? {} : { folders: { ...s.folders, [accountId]: next } }
  })
}

export function useMailNav(scope: MailScope) {
  return useSyncExternalStore(
    subscribe,
    () => states[scope],
    () => states[scope],
  )
}

export const mailPath = (scope: MailScope) => (scope === 'private' ? '/prywatne/poczta' : '/poczta')
export const mailCtx = (scope: MailScope, companyId: string | null | undefined, userId: string | null | undefined) =>
  scope === 'private' ? `p:${userId ?? ''}` : `c:${companyId ?? ''}`

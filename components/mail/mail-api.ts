'use client'

import { MT } from '@/lib/mail/texts'
import type { MailAccountPublic, MailFolder, MailListItem, MailMessage } from '@/lib/mail/types'

export interface MailPresetPublic {
  id: string
  name: string
  imap: { host: string; port: number; secure: boolean }
  smtp: { host: string; port: number; secure: boolean }
  hint: string | null
  /** Domeny adresów tego dostawcy (np. onet.pl, op.pl) – do podpowiedzi „włącz IMAP”. */
  domains?: string[]
}

export async function mailApi<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, { ...init, headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) }, cache: 'no-store' })
  const json = await res.json().catch(() => ({}))
  if (!res.ok) {
    const err = new Error(json.error || MT.errGeneric) as Error & { code?: string | null }
    err.code = json.code ?? null
    throw err
  }
  return json as T
}

export const accountUrl = (id: string, path = '') => `/api/poczta/accounts/${encodeURIComponent(id)}${path}`

export type { MailAccountPublic, MailFolder, MailListItem, MailMessage }

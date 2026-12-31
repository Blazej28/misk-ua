'use client'

import { toast } from 'sonner'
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
  let res: Response
  let json: { error?: string; code?: string | null } & Record<string, unknown>
  // Microsoft 365 ogranicza liczbę zapytań do skrzynki naraz („busy”): krótka przerwa i ponowienie (tylko odczyty)
  const retries = !init?.method || init.method === 'GET' ? 3 : 1
  for (let attempt = 0; ; attempt++) {
    res = await fetch(url, {
      ...init,
      headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) },
      cache: 'no-store',
    })
    json = await res.json().catch(() => ({}))
    if (res.ok || json.code !== 'busy' || attempt >= retries) break
    toast.loading(MT.mailBusyRetry, { id: 'mail-busy' })
    await new Promise(r => setTimeout(r, 1500 * (attempt + 1) + Math.random() * 500))
  }
  toast.dismiss('mail-busy')
  if (!res.ok) {
    const err = new Error(json.error || MT.errGeneric) as Error & { code?: string | null }
    err.code = json.code ?? null
    throw err
  }
  return json as T
}

export const accountUrl = (id: string, path = '') => `/api/poczta/accounts/${encodeURIComponent(id)}${path}`

export type { MailAccountPublic, MailFolder, MailListItem, MailMessage }

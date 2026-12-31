'use client'

import { onSessionReset } from '@/lib/session-reset'
import type { MailListItem, MailMessage } from '@/lib/mail/types'

/**
 * Pamięć Poczty w przeglądarce na czas otwartej karty (nic nie trafia na dysk ani do bazy – po odświeżeniu strony znika):
 * otwarte i wczytane z wyprzedzeniem maile, ostatnie listy folderów i pobrane załączniki.
 * Dzięki temu ponowne otwarcie maila jest natychmiastowe, a lista pokazuje się od razu i odświeża w tle.
 */
const MAX_MESSAGES = 60
const MAX_LISTS = 30
const MAX_BLOB_BYTES = 60 * 1024 * 1024

const messages = new Map<string, MailMessage>()
const lists = new Map<string, { items: MailListItem[]; hasMore: boolean; at: number }>()
const blobs = new Map<string, Blob>()
let blobBytes = 0
const pending = new Map<string, Promise<MailMessage>>()
onSessionReset(() => {
  for (const m of [messages, lists, blobs, pending]) m.clear()
  blobBytes = 0
})

const touch = <K, V>(m: Map<K, V>, k: K, v: V, max: number) => {
  m.delete(k)
  m.set(k, v)
  while (m.size > max) m.delete(m.keys().next().value as K)
}

export const msgKey = (account: string, folder: string, id: string) => `${account}\u0000${folder}\u0000${id}`
export const listKey = (account: string, folder: string, q: string) => `${account}\u0000${folder}\u0000${q}`

export const cachedMessage = (k: string) => messages.get(k) ?? null
export const rememberMessage = (k: string, m: MailMessage) => touch(messages, k, m, MAX_MESSAGES)
export const patchCachedMessage = (k: string, p: Partial<MailMessage>) => {
  const m = messages.get(k)
  if (m) messages.set(k, { ...m, ...p })
}
export const forgetMessage = (k: string) => messages.delete(k)

/** Jedno pobranie naraz dla tego samego maila (kliknięcie w trakcie wczytywania z wyprzedzeniem nie pobiera drugi raz). */
export function loadOnce(k: string, fn: () => Promise<MailMessage>): Promise<MailMessage> {
  const p = pending.get(k)
  if (p) return p
  const run = fn()
    .then(m => (rememberMessage(k, m), m))
    .finally(() => pending.delete(k))
  pending.set(k, run)
  return run
}
export const isLoading = (k: string) => pending.has(k)

export const cachedList = (k: string) => lists.get(k) ?? null
export const rememberList = (k: string, items: MailListItem[], hasMore: boolean) =>
  touch(lists, k, { items, hasMore, at: Date.now() }, MAX_LISTS)

/** Załącznik pobrany raz (podgląd, „Do Moich dokumentów”, odpowiedź z protokołem) – kolejne użycie bez pobierania z serwera. */
export async function attachmentBlob(url: string): Promise<Blob> {
  const hit = blobs.get(url)
  if (hit) return hit
  const res = await fetch(url)
  if (!res.ok) throw new Error((await res.json().catch(() => ({})))?.error || res.statusText)
  const b = await res.blob()
  if (b.size < 25 * 1024 * 1024) {
    blobs.set(url, b)
    blobBytes += b.size
    for (const [k, v] of blobs) {
      if (blobBytes <= MAX_BLOB_BYTES) break
      blobs.delete(k)
      blobBytes -= v.size
    }
  }
  return b
}

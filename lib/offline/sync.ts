'use client'

import { APP_LOCALE } from '@/lib/country'
import { isNetworkError, listOfflineItems, removeOfflineItem, updateOfflineItem, type OfflineItem } from './queue'

function fileOf(item: OfflineItem): File {
  const blob = item.blob as Blob
  const type = blob.type || (item.kind === 'voice' ? 'audio/webm' : 'image/jpeg')
  const ext =
    item.kind === 'voice'
      ? type.includes('mp4')
        ? 'm4a'
        : type.includes('ogg')
          ? 'ogg'
          : 'webm'
      : type.includes('pdf')
        ? 'pdf'
        : type.includes('png')
          ? 'png'
          : 'jpg'
  return new File([blob], item.name || `${item.kind === 'voice' ? 'nagranie' : 'dokument'}.${ext}`, { type })
}

/** Sesja wygasła: rzecz zostaje w urządzeniu i wyśle się po zalogowaniu (jak przy braku internetu). */
const LOGGED_OUT = { ok: false as const, error: 'Zaloguj się ponownie, żeby wysłać', network: true }

const when = (iso: string) =>
  new Date(iso).toLocaleString(APP_LOCALE, { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })

/**
 * Wysyła jedną rzecz zapisaną offline tą samą drogą co online:
 * - nagranie → Wiadomości głosowe (przepisanie na tekst); „zapytaj księgową …” idzie od razu do księgowej,
 *   a inne polecenia NIE wykonują się same – czekają w Wiadomościach głosowych do sprawdzenia,
 * - zdjęcie / PDF → „Dodaj dokument” z rozpoznaniem rodzaju (jak spinacz w MiSCe).
 * Notatek nie wysyła (użytkownik sam decyduje, czy wysłać je do MiSKi).
 */
export async function sendOfflineItem(
  item: OfflineItem,
): Promise<{ ok: true; info: string } | { ok: false; error: string; network: boolean }> {
  try {
    if (item.kind === 'voice' && item.blob) {
      const fd = new FormData()
      fd.append('companyId', item.companyId)
      // Powtórzona wysyłka tego samego nagrania (druga karta, zerwane połączenie) nie tworzy drugiego
      fd.append('clientKey', item.id)
      fd.append('file', fileOf(item))
      const r = await fetch('/api/voice/messages', { method: 'POST', body: fd })
      if (r.status === 401) return LOGGED_OUT
      const d = await r.json().catch(() => ({}))
      if (!r.ok) return { ok: false, error: d.error || 'Nie udało się wysłać nagrania', network: false }
      if (d.intent === 'accountant' && d.id && !d.forwarded) {
        const f = await fetch(`/api/voice/messages/${d.id}/forward`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ note: `Nagrane bez internetu ${when(item.createdAt)}` }),
        })
        if (f.ok) return { ok: true, info: 'Nagranie przekazane księgowej' }
      }
      return { ok: true, info: 'Nagranie przepisane – jest w Wiadomościach głosowych' }
    }
    if (item.kind === 'photo' && item.blob) {
      const fd = new FormData()
      fd.append('companyId', item.companyId)
      fd.append('documentType', 'auto')
      fd.append('file', fileOf(item))
      fd.append(
        'description',
        [`Dodane bez internetu ${when(item.createdAt)}`, item.text?.trim()].filter(Boolean).join(' – ').slice(0, 5000),
      )
      const r = await fetch('/api/documents/upload', { method: 'POST', body: fd })
      if (r.status === 401) return LOGGED_OUT
      const d = await r.json().catch(() => ({}))
      if (!r.ok || d.success === false)
        return { ok: false, error: d.error || 'Nie udało się wysłać dokumentu', network: false }
      return { ok: true, info: 'Dokument dodany do Moich dokumentów' }
    }
    return { ok: false, error: 'Nieznany rodzaj', network: false }
  } catch (e) {
    return { ok: false, error: (e as Error).message, network: isNetworkError(e) }
  }
}

let running: Promise<{ sent: number; failed: number }> | null = null

/** Wysyła wszystkie czekające nagrania i zdjęcia (po kolei). Notatki i rzeczy z błędem serwera zostają. */
export function flushOfflineQueue(userId: string | null | undefined): Promise<{ sent: number; failed: number }> {
  if (running) return running
  running = (async () => {
    try {
      const locks = typeof navigator !== 'undefined' ? navigator.locks : undefined
      if (!locks) return await sendQueue(userId)
      // Druga otwarta karta właśnie wysyła tę samą kolejkę: ta nic nie robi
      return await locks.request('misk-offline-wysylka', { ifAvailable: true }, async lock =>
        lock ? await sendQueue(userId) : { sent: 0, failed: 0 },
      )
    } finally {
      running = null
    }
  })()
  return running
}

async function sendQueue(userId: string | null | undefined): Promise<{ sent: number; failed: number }> {
  let sent = 0
  let failed = 0
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return { sent, failed }
  for (const item of await listOfflineItems(userId)) {
    if (item.kind === 'note' || item.error) continue
    const res = await sendOfflineItem(item)
    if (res.ok) {
      await removeOfflineItem(item.id)
      sent++
    } else if (res.network) {
      break // internet znowu zniknął – spróbujemy przy następnym powrocie
    } else {
      failed++
      await updateOfflineItem({ ...item, error: res.error })
    }
  }
  return { sent, failed }
}

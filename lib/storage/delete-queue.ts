import type { EventPayloads } from '@/lib/events/handlers'
import { safeErrorText } from '@/lib/security/safe-error'
import { isPreviewPath, previewPathFor } from '@/lib/storage/image-preview'
import { deletePrivateFiles, isSafeBlobPath } from '@/lib/storage/private-blob'
import { fetchAllByKey } from '@/lib/supabase/fetch-all'
import { createServiceRoleClient } from '@/lib/supabase/server'

/**
 * Trwałe usuwanie plików z prywatnego magazynu (audyt 360° A03).
 *
 * Zlecenie zapisuje się w domain_events PRZED usunięciem wiersza z bazy, a plik znika po nim. Przerwanie w dowolnym
 * miejscu albo awaria magazynu nie zostawia pliku na zawsze: zlecenie ponawia cron /api/cron/zdarzenia. Cron bierze
 * tylko zlecenia starsze niż najdłuższe żądanie (RETRY_AFTER_MS w lib/events/outbox.ts): świeże mogłoby trafić na
 * wiersz, który żądanie dopiero usunie, i zostać uznane za wykonane.
 * Plik, na który wskazuje jeszcze jakiś wiersz, zostaje (np. usunięcie wiersza się nie udało albo dokument wrócił
 * do tej samej firmy pod tą samą ścieżką), więc zlecenie wolno powtórzyć o każdej porze.
 */

const IN_CHUNK = 50
const DEL_CHUNK = 100

type Ref = { table: string; column: string; prefix: string; url?: boolean }
/** Kolumny ze ścieżką pliku, które sprawdzamy przed usunięciem. `url`: w kolumnie jest adres /api/files/<ścieżka>. */
export const REFS: Ref[] = [
  { table: 'documents', column: 'file_path', prefix: 'documents/' },
  { table: 'documents', column: 'file_path', prefix: 'whatsapp/' },
  { table: 'documents', column: 'file_url', prefix: 'whatsapp/', url: true },
  { table: 'whatsapp_messages', column: 'stored_file_url', prefix: 'whatsapp/', url: true },
  { table: 'documents', column: 'e_signed_file_path', prefix: 'documents/' },
  { table: 'documents', column: 'unsigned_file_path', prefix: 'documents/' },
  { table: 'insurance_policies', column: 'document_url', prefix: 'documents/', url: true },
  { table: 'insurance_policies', column: 'payment_confirmation_url', prefix: 'documents/', url: true },
]

/** Które z plików są jeszcze używane. Błąd bazy = wyjątek: bez pewności niczego nie usuwamy. */
export async function referencedPaths(paths: string[]): Promise<Set<string>> {
  const db = createServiceRoleClient()
  const used = new Set<string>()
  for (const r of REFS) {
    const mine = paths.filter(p => p.startsWith(r.prefix))
    for (let i = 0; i < mine.length; i += IN_CHUNK) {
      const byValue = new Map<string, string>()
      for (const p of mine.slice(i, i + IN_CHUNK)) {
        byValue.set(p, p)
        if (r.url) byValue.set(`/api/files/${p}`, p)
      }
      const { data, error } = await db
        .from(r.table)
        .select(r.column)
        .in(r.column, [...byValue.keys()])
      if (error) throw new Error(`${r.table}.${r.column}: ${error.message}`)
      for (const row of (data ?? []) as unknown as Record<string, string>[]) {
        const p = byValue.get(row[r.column])
        if (p) used.add(p)
      }
    }
  }
  return used
}

/** Krok zdarzenia `file.delete`: usuwa nieużywane pliki razem z podglądami. Błąd magazynu = wyjątek → ponowienie. */
export async function deleteUnreferencedFiles(paths: string[]): Promise<void> {
  const safe = [...new Set(paths)].filter(p => isSafeBlobPath(p) && !isPreviewPath(p))
  if (!safe.length) return
  const used = await referencedPaths(safe)
  const gone = safe.filter(p => !used.has(p)).flatMap(p => [p, previewPathFor(p)])
  for (let i = 0; i < gone.length; i += DEL_CHUNK) await deletePrivateFiles(gone.slice(i, i + DEL_CHUNK))
}

export interface FileRemoval {
  /** Zlecenie jest w bazie. `false` = nie zaczynaj zmiany, po której plik zostałby bez wiersza (patrz queueFileDeletion). */
  queued: boolean
  /** Usuwa pliki, których nic już nie używa. Nigdy nie rzuca wyjątku; nieudane ponawia cron. */
  run: () => Promise<{ ok: boolean }>
  /** Plik ma już swój wiersz i zostaje – zamyka zlecenie (bez tego cron i tak by go nie usunął). */
  keep: () => Promise<void>
}

/**
 * Zleca usunięcie plików. Dwa zastosowania, w obu zlecenie musi powstać PIERWSZE:
 * - usuwanie: `queueFileDeletion(paths)` → gdy `queued`, usunięcie wiersza → `run()`,
 * - wgrywanie: `queueFileDeletion([path])` → gdy `queued`, zapis pliku i wiersza → `keep()`, a przy błędzie `run()`.
 * Gdy zlecenia nie da się zapisać (`queued: false`), trasa odmawia i niczego nie zmienia. Inaczej awaria kolejki
 * razem z awarią magazynu zostawiałaby plik bez wiersza i bez zlecenia.
 */
export async function queueFileDeletion(paths: (string | null | undefined)[]): Promise<FileRemoval> {
  const list = [...new Set(paths.filter((p): p is string => !!p))]
  if (!list.length) return { queued: true, run: async () => ({ ok: true }), keep: async () => undefined }
  return queueRequest('file.delete', { paths: list })
}

const NOT_QUEUED: FileRemoval = { queued: false, run: async () => ({ ok: false }), keep: async () => undefined }

/** Zleca usunięcie wszystkich plików firmy. Wołać PRZED jej trwałym usunięciem, a `run()` po nim. */
export async function queueCompanyFilesDeletion(companyId: string): Promise<FileRemoval> {
  try {
    const whatsapp = await whatsappPaths(q => q.eq('company_id', companyId))
    return await queueRequest('company.files.delete', { companyId, whatsapp })
  } catch (e) {
    console.error('[pliki] załączniki WhatsApp firmy:', safeErrorText(e))
    return NOT_QUEUED
  }
}

/**
 * Zleca usunięcie prywatnych plików konta (PIT-11, wyciągi, paragony) i załączników z WhatsAppa, które ta osoba wysłała,
 * a które nie trafiły do żadnej firmy (`phones`: numery tego konta). Wołać PRZED usunięciem konta, a `run()` po nim.
 */
export async function queueUserFilesDeletion(userId: string, phones: string[]): Promise<FileRemoval> {
  try {
    const whatsapp = phones.length
      ? await whatsappPaths(q => q.is('company_id', null).in('user_phone', phones))
      : ([] as string[])
    return await queueRequest('user.files.delete', { userId, whatsapp })
  } catch (e) {
    console.error('[pliki] załączniki WhatsApp konta:', safeErrorText(e))
    return NOT_QUEUED
  }
}

interface WaQuery extends PromiseLike<{ data: WaRow[] | null; error: { message: string } | null }> {
  eq(column: string, value: string): WaQuery
  is(column: string, value: null): WaQuery
  in(column: string, values: string[]): WaQuery
  gt(column: string, value: string): WaQuery
}
type WaRow = { id: string; stored_file_url: string | null; media_url: string | null }

/** Pliki z rozmów WhatsApp wybranych wierszy. Błąd bazy = wyjątek. */
async function whatsappPaths(where: (q: WaQuery) => WaQuery): Promise<string[]> {
  const db = createServiceRoleClient()
  const rows = await fetchAllByKey<WaRow>((after, size) => {
    const q = where(
      db
        .from('whatsapp_messages')
        .select('id, stored_file_url, media_url')
        .order('id')
        .limit(size) as unknown as WaQuery,
    )
    return after ? q.gt('id', after) : q
  }, 'id')
  const out = new Set<string>()
  for (const r of rows)
    for (const u of [r.stored_file_url, r.media_url]) {
      const p = String(u ?? '').replace(/^\/api\/files\//, '')
      if (p.startsWith('whatsapp/') && isSafeBlobPath(p)) out.add(p)
    }
  return [...out]
}

type Request = 'file.delete' | 'company.files.delete' | 'user.files.delete'

async function queueRequest<T extends Request>(type: T, payload: EventPayloads[T]): Promise<FileRemoval> {
  const id = await saveRequest(type, payload)
  return {
    queued: !!id,
    run: async () => {
      try {
        const { dispatch } = await import('@/lib/events/outbox')
        const r = await dispatch({ id, type, payload: { ...payload }, done_handlers: [], attempts: 0 })
        return { ok: r.ok && !r.busy }
      } catch (e) {
        console.error('[pliki] usuwanie:', safeErrorText(e))
        return { ok: false }
      }
    },
    keep: async () => {
      if (!id) return
      try {
        const { error } = await createServiceRoleClient()
          .from('domain_events')
          .update({ processed_at: new Date().toISOString() })
          .eq('id', id)
        if (error) console.error('[pliki] zamknięcie zlecenia:', error.message)
      } catch (e) {
        console.error('[pliki] zamknięcie zlecenia:', safeErrorText(e))
      }
    },
  }
}

/** Zapis zlecenia w domain_events; null = nie udało się. */
async function saveRequest(type: Request, payload: EventPayloads[Request]): Promise<string | null> {
  try {
    const { data, error } = await createServiceRoleClient()
      .from('domain_events')
      // Klucz losowy: każde zlecenie jest osobne, powtórzenie niczego nie psuje
      .insert({ type, key: crypto.randomUUID(), payload })
      .select('id')
      .single()
    if (!error) return String(data.id)
    console.error('[pliki] zapis zlecenia usunięcia:', error.message)
  } catch (e) {
    console.error('[pliki] zapis zlecenia usunięcia:', safeErrorText(e))
  }
  return null
}

/**
 * Zleca i od razu wykonuje usunięcie, gdy wiersza już nie ma. Nowy kod niech woła queueFileDeletion PRZED zmianą wiersza:
 * tutaj awaria kolejki i magazynu naraz zostawia plik (próbujemy zapisać zlecenie jeszcze raz i zgłaszamy błąd w logu).
 */
export async function deleteFilesReliably(paths: (string | null | undefined)[]): Promise<{ ok: boolean }> {
  const removal = await queueFileDeletion(paths)
  const r = await removal.run()
  if (r.ok || removal.queued) return r
  const again = await queueFileDeletion(paths)
  if (!again.queued) console.error('[pliki] plik bez zlecenia usunięcia (awaria kolejki i magazynu)')
  return r
}

import { copy, del, list } from '@vercel/blob'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { fetchAllByKey } from '@/lib/supabase/fetch-all'
import { FILES_ROUTE_PREFIX } from '@/lib/storage/file-url'
import { companyIdFromDocumentPath, fileRouteUrl, isSafeBlobPath } from '@/lib/storage/private-blob'
import {
  deleteFilesReliably,
  deleteUnreferencedFiles,
  queueFileDeletion,
  REFS,
  type FileRemoval,
} from '@/lib/storage/delete-queue'
import { isPreviewPath, previewPathFor } from '@/lib/storage/image-preview'

/**
 * Usuwanie plików z prywatnego Blob razem z danymi (przegląd architektury C-09):
 * - usunięty dokument / polisa → plik i jego lekki podgląd (`.podglad.webp`),
 * - trwale usunięta firma → wszystkie jej pliki (`documents/<firma>/…`, `messages/<firma>/…`, załączniki WhatsApp
 *   i magazyn Supabase: umowy, akta kadrowe, nagrania…), poza plikami, na które wskazują jeszcze dane innych firm,
 * - usunięte konto → jego prywatne pliki (`personal/<osoba>/…`: PIT-11, wyciągi, paragony),
 * - dokument przeniesiony do innej firmy → kopia pliku w folderze nowej firmy, żeby usunięcie starej firmy
 *   nie zabrało pliku nowej.
 */

const DEL_CHUNK = 100

interface RefQuery extends PromiseLike<{ data: Record<string, string>[] | null; error: { message: string } | null }> {
  gt(column: string, value: string): RefQuery
}

/** Ścieżka w magazynie z zapisanego adresu (`/api/files/<ścieżka>`, adres Blob albo sama ścieżka). */
export function storedPath(urlOrPath: string | null | undefined): string | null {
  if (!urlOrPath) return null
  let p = urlOrPath.trim()
  if (p.startsWith(FILES_ROUTE_PREFIX)) p = p.slice(FILES_ROUTE_PREFIX.length)
  else if (/^https?:\/\//.test(p)) {
    try {
      p = new URL(p).pathname.replace(/^\//, '')
    } catch {
      return null
    }
  }
  p = decodeURIComponent(p.split('?')[0])
  return isSafeBlobPath(p) ? p : null
}

/** Zlecenie usunięcia plików zapisane PRZED zmianą wiersza (zasady: queueFileDeletion). */
export function queueStoredFiles(paths: (string | null | undefined)[]): Promise<FileRemoval> {
  return queueFileDeletion(paths.map(storedPath).filter(p => !!p && !isPreviewPath(p)))
}

/**
 * Usuwa pliki (i ich podglądy). Wpis w bazie jest już usunięty, więc błąd magazynu nie przerywa – zlecenie zostaje
 * w kolejce i ponawia je cron (lib/storage/delete-queue.ts). Zwraca liczbę plików.
 */
export async function deleteStoredFiles(paths: (string | null | undefined)[]): Promise<number> {
  const all = [...new Set(paths.map(storedPath))].filter((p): p is string => !!p && !isPreviewPath(p))
  if (all.length) await deleteFilesReliably(all)
  return all.length
}

/**
 * Pliki trwale usuniętej firmy. Dopóki istnieje wiersz `companies`, nic nie usuwa (baza odmówiła trwałego usunięcia).
 * Po nim CASCADE usunął jej wiersze, więc wpisy, które jeszcze wskazują na jej folder, należą do innych firm – ich pliki
 * zostają. Przerwane usuwanie wolno powtórzyć: idzie od nowa po plikach, które zostały.
 */
export async function purgeCompanyFiles(
  companyId: string,
  whatsapp: string[] = [],
): Promise<{ deleted: number; kept: number }> {
  if (!/^[A-Za-z0-9_-]+$/.test(companyId)) return { deleted: 0, kept: 0 }
  // Wszystkie strony i wyjątek przy błędzie: ucięta albo pusta lista = skasowane pliki innych firm
  const db = createServiceRoleClient()
  const company = await db.from('companies').select('id').eq('id', companyId).maybeSingle()
  if (company.error) throw new Error(company.error.message)
  if (company.data) return { deleted: 0, kept: 0 }
  const keep = new Set<string>()
  for (const { table, column, prefix, url } of REFS.filter(r => r.prefix === 'documents/')) {
    for (const start of url ? [prefix, `${FILES_ROUTE_PREFIX}${prefix}`] : [prefix]) {
      const refs = await fetchAllByKey<Record<string, string>>((after, size) => {
        const q = db
          .from(table)
          .select(`id, ${column}`)
          .like(column, `${start}${companyId}/%`)
          .order('id')
          .limit(size) as unknown as RefQuery
        return after ? q.gt('id', after) : q
      }, 'id')
      for (const r of refs) {
        const p = storedPath(r[column])
        if (p) keep.add(p).add(previewPathFor(p))
      }
    }
  }
  const out = { deleted: 0, kept: 0 }
  for (const prefix of [`documents/${companyId}/`, `messages/${companyId}/`]) {
    const r = await purgePrefix(prefix, keep)
    out.deleted += r.deleted
    out.kept += r.kept
  }
  const s = await purgeCompanyStorage(companyId)
  await deleteUnreferencedFiles(whatsapp)
  return { deleted: out.deleted + s.deleted, kept: out.kept + s.kept }
}

/** Prywatne pliki usuniętego konta (personal/<osoba>/…). Dopóki konto istnieje, nic nie usuwa. Wolno powtórzyć. */
export async function purgeUserFiles(userId: string, whatsapp: string[] = []): Promise<{ deleted: number }> {
  const folder = userId.replace(/[^A-Za-z0-9_-]/g, '')
  if (!folder || folder !== userId) return { deleted: 0 }
  const user = await createServiceRoleClient().from('users').select('id').eq('id', userId).maybeSingle()
  if (user.error) throw new Error(user.error.message)
  if (user.data) return { deleted: 0 }
  const { deleted } = await purgePrefix(`personal/${folder}/`, new Set())
  await deleteUnreferencedFiles(whatsapp)
  return { deleted }
}

/** Kolumny ze ścieżką w magazynie Supabase: plik, na który wskazuje wiersz innej firmy, zostaje. */
const STORAGE_REFS = [
  ['sales_invoice_attachments', 'storage_path'],
  ['company_contracts', 'storage_path'],
  ['project_contracts', 'storage_path'],
  ['attendance_worker_documents', 'storage_path'],
  ['company_financing_files', 'storage_path'],
  ['tpr_files', 'storage_path'],
  ['customer_shared_files', 'path'],
] as const
const REF_CHUNK = 50

/** Pliki usuniętej firmy w magazynie Supabase: umowy, akta kadrowe, e-podpisy, nagrania, pieczątki, zdjęcia. */
async function purgeCompanyStorage(companyId: string): Promise<{ deleted: number; kept: number }> {
  const db = createServiceRoleClient()
  const out = { deleted: 0, kept: 0 }
  let after = ''
  for (;;) {
    const { data, error } = await db.rpc('misk_deleted_company_storage', {
      p_company: companyId,
      p_after: after,
      p_limit: 500,
    })
    if (error) throw new Error(error.message)
    const files = (data ?? []) as { key: string; bucket: string; path: string }[]
    if (!files.length) return out
    after = files[files.length - 1].key
    const used = new Set<string>()
    for (let i = 0; i < files.length; i += REF_CHUNK) {
      const paths = files.slice(i, i + REF_CHUNK).map(f => f.path)
      for (const [table, column] of STORAGE_REFS) {
        const refs = await db.from(table).select(column).in(column, paths)
        if (refs.error) throw new Error(`${table}: ${refs.error.message}`)
        for (const r of (refs.data ?? []) as unknown as Record<string, string>[]) used.add(r[column])
      }
    }
    const byBucket = new Map<string, string[]>()
    for (const f of files)
      if (used.has(f.path)) out.kept++
      else byBucket.set(f.bucket, [...(byBucket.get(f.bucket) ?? []), f.path])
    for (const [bucket, paths] of byBucket)
      for (let i = 0; i < paths.length; i += DEL_CHUNK) {
        const part = paths.slice(i, i + DEL_CHUNK)
        const r = await db.storage.from(bucket).remove(part)
        if (r.error) throw new Error(`${bucket}: ${r.error.message}`)
        out.deleted += part.length
      }
  }
}

/** Kasuje wszystkie pliki z folderu w prywatnym Blob, poza `keep`. */
async function purgePrefix(prefix: string, keep: Set<string>): Promise<{ deleted: number; kept: number }> {
  let deleted = 0
  let kept = 0
  let cursor: string | undefined
  do {
    const page = await list({ prefix, cursor, limit: 1000 })
    const gone = page.blobs.map(b => b.pathname).filter(p => !keep.has(p))
    kept += page.blobs.length - gone.length
    for (let i = 0; i < gone.length; i += DEL_CHUNK) await del(gone.slice(i, i + DEL_CHUNK))
    deleted += gone.length
    cursor = page.hasMore ? page.cursor : undefined
  } while (cursor)
  return { deleted, kept }
}

/** Ścieżka tego samego pliku w folderze innej firmy (`documents/<stara>/2026/03/x.pdf` → `documents/<nowa>/2026/03/x.pdf`). */
export function pathInCompany(path: string, targetCompanyId: string): string | null {
  const from = companyIdFromDocumentPath(path)
  if (!from || !/^[A-Za-z0-9_-]+$/.test(targetCompanyId)) return null
  const out = `documents/${targetCompanyId}/${path.slice(`documents/${from}/`.length)}`
  return isSafeBlobPath(out) ? out : null
}

/**
 * Kopia pliku dokumentu w folderze firmy docelowej (przeniesienie dokumentu). Zwraca nową ścieżkę i adres
 * albo null (plik spoza `documents/`, brak pliku) – wtedy dokument wskazuje dalej na stary plik.
 */
export async function copyFileToCompany(
  path: string,
  targetCompanyId: string,
): Promise<{ path: string; url: string } | null> {
  const to = pathInCompany(path, targetCompanyId)
  if (!to || to === path) return null
  try {
    const r = await copy(path, to, { access: 'private', addRandomSuffix: false, allowOverwrite: true })
    return { path: r.pathname, url: fileRouteUrl(r.pathname) }
  } catch (e) {
    console.warn('[storage/retention] copy:', (e as Error).message)
    return null
  }
}

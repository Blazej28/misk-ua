import { apiError } from '@/lib/http/api-errors'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireCompanyAccess, requireUser, type CompanyAccess } from '@/lib/auth/company-access'
import { putPrivateFile } from '@/lib/storage/private-blob'

/**
 * Wiadomości między użytkownikami firmy.
 *
 * Kto widzi rozmowę: TYLKO jej uczestnicy (wiersz w message_thread_members), którzy nadal należą do firmy.
 * Rola w firmie nie ma znaczenia – każda rola (także Kadry i Tylko podgląd) może pisać i wysyłać pliki,
 * ale nie widzi cudzych rozmów. Superadmin też musi być uczestnikiem, żeby czytać rozmowę.
 */

export interface ThreadRow {
  id: string
  company_id: string
  subject: string
  created_by: string | null
  last_message_at: string
  created_at: string
}

type Result<T> = ({ error?: undefined } & T) | { error: Response }

/** Rozmowa po id + sprawdzenie, że zalogowana osoba jest jej uczestnikiem i ma dostęp do firmy. 404 dla obcych. */
export async function requireThreadMember(
  threadId: string | null | undefined,
  /** Pisanie w rozmowie: bez roli „Tylko podgląd” (przegląd 15.12, E13). */
  write = false,
): Promise<Result<{ access: CompanyAccess; thread: ThreadRow }>> {
  const u = await requireUser()
  if (u.error) return u
  if (!threadId || !/^[0-9a-f-]{36}$/.test(threadId)) return { error: apiError(404, 'conversation_not_found') }
  const supabase = createServiceRoleClient()
  const [{ data: thread }, { data: member }] = await Promise.all([
    supabase.from('message_threads').select('*').eq('id', threadId).maybeSingle(),
    supabase
      .from('message_thread_members')
      .select('user_id')
      .eq('thread_id', threadId)
      .eq('user_id', u.user.id)
      .maybeSingle(),
  ])
  if (!thread || !member) return { error: apiError(404, 'conversation_not_found') }
  const g = await requireCompanyAccess((thread as ThreadRow).company_id, { write })
  if (g.error) return g
  return { access: g.access, thread: thread as ThreadRow }
}

/** Id osób należących do firmy (z tej listy wolno wybierać odbiorców). */
export async function companyMemberIds(companyId: string): Promise<Set<string>> {
  const supabase = createServiceRoleClient()
  const { data } = await supabase
    .from('company_users')
    .select('user_id, companies!inner(deleted_at)')
    .eq('company_id', companyId)
    .is('companies.deleted_at', null)
  return new Set((data ?? []).map((r: { user_id: string }) => r.user_id).filter(Boolean))
}

// Pliki

/** Limit treści żądania na Vercel to ~4,5 MB, więc pliki wysyłamy pojedynczo do 4 MB. */
export const MESSAGE_FILE_MAX_BYTES = 4 * 1024 * 1024
export const MESSAGE_REQUEST_MAX_BYTES = Math.floor(4.4 * 1024 * 1024)
export const MESSAGE_MAX_FILES = 5

export const MESSAGE_ALLOWED_MIME = [
  'application/pdf',
  'image/jpeg',
  'image/png',
  'image/webp',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/msword',
  'application/vnd.ms-excel',
  'text/csv',
  'text/plain',
  // dokumenty podpisane Profilem Zaufanym / podpisem kwalifikowanym (XAdES)
  'application/xml',
  'text/xml',
] as const

export function checkFiles(files: File[]): string | null {
  if (files.length > MESSAGE_MAX_FILES) return `Możesz dołączyć najwyżej ${MESSAGE_MAX_FILES} plików naraz`
  let total = 0
  for (const f of files) {
    if (f.size === 0) return `Plik ${f.name} jest pusty`
    if (f.size > MESSAGE_FILE_MAX_BYTES) return `Plik ${f.name} jest za duży (najwyżej 4 MB)`
    if (!(MESSAGE_ALLOWED_MIME as readonly string[]).includes(f.type)) return `Typ pliku ${f.name} nie jest obsługiwany`
    total += f.size
  }
  if (total > MESSAGE_REQUEST_MAX_BYTES) return 'Pliki razem są za duże (najwyżej ok. 4 MB w jednej wiadomości)'
  return null
}

export function safeFileName(name: string): string {
  const cleaned = name
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/Ł/g, 'L')
    .replace(/ł/g, 'l')
    .replace(/[^A-Za-z0-9._-]/g, '_')
    .replace(/_+/g, '_')
    .replace(/^[._]+/, '')
    .slice(-120)
  return cleaned || 'plik'
}

/** Zapisuje plik w prywatnym Blob pod messages/<firma>/<rozmowa>/... i zwraca ścieżkę. */
export async function storeMessageFile(companyId: string, threadId: string, file: File) {
  const rand = Math.random().toString(36).slice(2, 10)
  const pathname = `messages/${companyId}/${threadId}/${Date.now()}-${rand}-${safeFileName(file.name)}`
  const saved = await putPrivateFile(pathname, file, file.type)
  return { pathname: saved.pathname, url: saved.url }
}

/** Nazwa wyświetlana pliku: bez znaków sterujących, przycięta. */
export function displayFileName(name: string): string {
  return name.replace(/[\u0000-\u001f\u007f]/g, '').slice(0, 200) || 'plik'
}

export function cleanText(v: unknown, max: number): string {
  return typeof v === 'string'
    ? v
        .replace(/\u0000/g, '')
        .trim()
        .slice(0, max)
    : ''
}

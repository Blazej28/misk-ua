import crypto from 'crypto'
import type { NextResponse } from 'next/server'
import { get } from '@vercel/blob'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { jsonError, requireCompanyAccess } from '@/lib/auth/company-access'
import { hiddenHrDocumentIds } from '@/lib/documents/hr-only'
import { requireHrAccess } from '@/lib/hr/access'
import type { SessionUser } from '@/lib/session'
import { fileRouteUrl, isSafeBlobPath } from '@/lib/storage/private-blob'
import { ST } from './texts'

/** Obrazy pieczątek i podpisów: osobny prywatny magazyn (migracja), nigdy przez /api/files. */
export const STAMP_BUCKET = 'company-stamps'
export const STAMP_MAX_BYTES = 2 * 1024 * 1024
/** Pliki kadrowe (umowy) – ten sam magazyn co w lib/hr/contracts/esign-server.ts. */
export const HR_BUCKET = 'invoice-attachments'
export const STAMP_COLUMNS =
  'id, company_id, kind, label, person_name, person_function, width_px, height_px, width_mm, allowed_user_ids, created_by, created_at, updated_at'

export type Db = ReturnType<typeof createServiceRoleClient>

export interface StampRow {
  id: string
  company_id: string
  kind: string
  label: string
  person_name: string | null
  person_function: string | null
  width_px: number | null
  height_px: number | null
  width_mm: number
  allowed_user_ids: string[] | null
  created_by: string | null
  created_at: string
  updated_at: string | null
  storage_path?: string
}

/** Brak tabeli (migracja nieuruchomiona) → czytelny komunikat zamiast błędu 500. */
export const missingTable = (e: { code?: string; message?: string } | null | undefined) =>
  e?.code === '42P01' || e?.code === 'PGRST205'

/**
 * Dostęp do pieczątek firmy. Zarządza (dodaje, udostępnia, usuwa) tylko Właściciel albo Administrator –
 * według własnego wiersza w company_users, także gdy osoba jest superadminem (superadmin bez roli w firmie nie zarządza).
 * W podglądzie „jako inna osoba” nie da się używać cudzych pieczątek.
 */
export async function stampAccess(companyId: string | null | undefined) {
  const g = await requireCompanyAccess(companyId)
  if (g.error) return { error: g.error }
  const user = g.access.user
  const db = createServiceRoleClient()
  const { data: rows } = await db
    .from('company_users')
    .select('role')
    .eq('company_id', companyId!)
    .eq('user_id', user.id)
  const roles = (rows ?? []).map(r => r.role as string)
  const canManage = !g.access.previewBy && roles.some(r => r === 'company_owner' || r === 'company_admin')
  return { access: { user, companyId: companyId!, canManage, preview: !!g.access.previewBy, db } }
}

export const canUseStamp = (s: Pick<StampRow, 'allowed_user_ids'>, userId: string) =>
  (s.allowed_user_ids ?? []).includes(userId)

export async function loadStamp(db: Db, id: string): Promise<StampRow | null> {
  if (!/^[0-9a-f-]{36}$/.test(id)) return null
  const { data } = await db
    .from('company_stamps')
    .select(`${STAMP_COLUMNS}, storage_path`)
    .eq('id', id)
    .is('deleted_at', null)
    .maybeSingle()
  return (data as StampRow | null) ?? null
}

export async function downloadStampImage(db: Db, path: string): Promise<Uint8Array | null> {
  const { data } = await db.storage.from(STAMP_BUCKET).download(path)
  return data ? new Uint8Array(await data.arrayBuffer()) : null
}

export function newStampPath(companyId: string) {
  return `${companyId}/${crypto.randomUUID()}.png`
}

export const sha256 = (bytes: Uint8Array) => crypto.createHash('sha256').update(bytes).digest('hex')

/** Dokument źródłowy do podpisania pieczątką: plik PDF + dane do zapisania wyniku. */
export type Source =
  | { kind: 'document'; id: string; companyId: string; name: string; bytes: Uint8Array; row: Record<string, unknown> }
  | {
      kind: 'hr_document'
      id: string
      companyId: string
      name: string
      bytes: Uint8Array
      row: Record<string, unknown>
    }

type Err = { error: NextResponse }
type SourceResult = { source: Source; user: SessionUser } | Err

/** Wczytuje PDF z „Moje dokumenty” (documents) albo z kartoteki pracownika (attendance_worker_documents), sprawdzając dostęp. */
export async function loadSource(kind: string, id: string): Promise<SourceResult>
export async function loadSource(kind: string, id: string, opts: { urlOnly: true }): Promise<{ url: string } | Err>
export async function loadSource(
  kind: string,
  id: string,
  opts?: { urlOnly: true },
): Promise<SourceResult | { url: string } | Err> {
  if (!/^[0-9a-f-]{36}$/.test(id)) return { error: jsonError(404, ST.errNoFile) }
  const db = createServiceRoleClient()
  if (kind === 'document') {
    const { data: row } = await db.from('documents').select('*').eq('id', id).maybeSingle()
    if (!row?.company_id) return { error: jsonError(404, ST.errNoFile) }
    const g = await requireCompanyAccess(row.company_id as string, { view: 'documents', ownOnly: true })
    if (g.error) return { error: g.error }
    if (g.access.ownOnly && row.uploaded_by !== g.access.user.id) return { error: jsonError(404, ST.errNoFile) }
    if ((await hiddenHrDocumentIds(g.access, row.company_id as string)).has(id))
      return { error: jsonError(404, ST.errNoFile) }
    const path = blobPathOf(row)
    if (!path) return { error: jsonError(404, ST.errNoFile) }
    if (opts?.urlOnly) return { url: fileRouteUrl(path) }
    const bytes = await readBlob(path)
    if (!bytes) return { error: jsonError(404, ST.errNoFile) }
    return {
      user: g.access.user,
      source: {
        kind,
        id,
        companyId: row.company_id as string,
        name: String(row.file_name || row.original_file_name || 'dokument.pdf'),
        bytes,
        row,
      },
    }
  }
  if (kind === 'hr_document') {
    const { data: row } = await db.from('attendance_worker_documents').select('*').eq('id', id).maybeSingle()
    if (!row?.company_id || !row.storage_path) return { error: jsonError(404, ST.errNoFile) }
    const g = await requireHrAccess(row.company_id as string)
    if (g.error) return { error: g.error }
    if (opts?.urlOnly) {
      const { data: signed } = await db.storage.from(HR_BUCKET).createSignedUrl(row.storage_path as string, 120)
      return signed?.signedUrl ? { url: signed.signedUrl } : { error: jsonError(404, ST.errNoFile) }
    }
    const { data: blob } = await db.storage.from(HR_BUCKET).download(row.storage_path as string)
    if (!blob) return { error: jsonError(404, ST.errNoFile) }
    return {
      user: g.access.user,
      source: {
        kind,
        id,
        companyId: row.company_id as string,
        name: String(row.name || 'umowa.pdf'),
        bytes: new Uint8Array(await blob.arrayBuffer()),
        row,
      },
    }
  }
  return { error: jsonError(400, ST.errNoFile) }
}

function blobPathOf(row: Record<string, unknown>): string | null {
  const p = typeof row.file_path === 'string' ? row.file_path : null
  if (p && isSafeBlobPath(p)) return p
  const u = typeof row.file_url === 'string' ? row.file_url : ''
  const m = /^\/api\/files\/(.+)$/.exec(u)
  const fromUrl = m ? m[1].split('/').map(decodeURIComponent).join('/') : null
  return fromUrl && isSafeBlobPath(fromUrl) ? fromUrl : null
}

async function readBlob(pathname: string): Promise<Uint8Array | null> {
  try {
    const file = await get(pathname, { access: 'private' })
    if (!file || file.statusCode !== 200 || !file.stream) return null
    return new Uint8Array(await new Response(file.stream).arrayBuffer())
  } catch {
    return null
  }
}

/** Nazwa wersji z pieczątką: „Umowa 7_2026.pdf” → „Umowa 7_2026 – podpisano pieczątką.pdf”. */
export function stampedName(name: string) {
  const base = name.replace(/\.pdf$/i, '').replace(new RegExp(`\\s*[–-]\\s*${ST.signedSuffix}(\\s*\\(\\d+\\))?$`), '')
  return `${base} – ${ST.signedSuffix}.pdf`.slice(-200)
}

export function nowLabel(d = new Date()) {
  return d.toLocaleString(ST.locale, {
    timeZone: ST.timeZone,
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}

export function parseIds(raw: unknown): string[] {
  try {
    const v = typeof raw === 'string' ? JSON.parse(raw) : raw
    return Array.isArray(v)
      ? [...new Set(v.filter((x): x is string => typeof x === 'string' && /^[0-9a-f-]{36}$/.test(x)))].slice(0, 50)
      : []
  } catch {
    return []
  }
}

/** Tylko osoby z tej firmy (nie da się udostępnić pieczątki komuś spoza firmy). */
export async function validMembers(db: Db, companyId: string, ids: string[]) {
  if (!ids.length) return []
  const { data } = await db.from('company_users').select('user_id').eq('company_id', companyId).in('user_id', ids)
  return [...new Set((data ?? []).map(r => r.user_id as string))]
}

import { hasCompanyCodeLength } from '@/lib/country/ua/ids'
import { apiError } from '@/lib/http/api-errors'
import { isHrMigrationItem } from '@/lib/przeniesienie/hr-files'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireCompanyAccess } from '@/lib/auth/company-access'
import { isMissingTable } from '@/lib/db-missing'
import { safeErrorStatus, safeErrorText } from '@/lib/security/safe-error'
import { insertDocuments } from '@/lib/documents/store'
import { documentStoragePath } from '@/lib/documents/ingest'
import { fileSha256, findSameFile, setFileSha256 } from '@/lib/documents/file-hash'
import { putPrivateFile } from '@/lib/storage/private-blob'
import { formFile, StagedFileError } from '@/lib/storage/upload-staging'
import { MAX_UPLOAD_BYTES, MAX_UPLOAD_MB } from '@/lib/storage/upload-limits'
import { mimeFromName, sniffMime } from '@/lib/files/mime'
import { accountingScope } from '@/lib/tax-forms'
import {
  ITEM_BY_KEY,
  MIGRATION_STATUSES,
  MIGRATION_WHO,
  type MigrationProfile,
  type MigrationStatus,
  type MigrationWho,
} from '@/lib/przeniesienie/checklist'
import {
  defaultAction,
  fileHead,
  fileTaxpayerNip,
  recognizeFile,
  type Recognition,
} from '@/lib/przeniesienie/recognize'
import { recognizeWithAi } from '@/lib/przeniesienie/ai'
import { todayInCountry } from '@/lib/today'

/**
 * Panel Bomba – przenoszenie danych ze starego biura.
 * GET    ?companyId – forma firmy, checklista (zapisane stany) i pliki wrzucone do skrytki.
 * POST   multipart (companyId, file) – zapis pliku w Moich dokumentach, rozpoznanie, przypięcie do pozycji.
 * PATCH  { company_id, item_key, status?, who?, note? } – stan pozycji; { company_id, file_id, item_key } – zmiana pozycji pliku.
 * DELETE ?companyId&fileId – usuwa plik z listy panelu (dokument zostaje w Moich dokumentach).
 */

export const dynamic = 'force-dynamic'
export const maxDuration = 120

const MISSING =
  'Panel Bomba czeka na uruchomienie skryptu bazy 411-panel-bomba-przeniesienie.sql (uruchomi się sam po scaleniu).'

function dbError(err: { code?: string; message?: string }) {
  if (isMissingTable(err)) return NextResponse.json({ error: MISSING, missing: true }, { status: 503 })
  return NextResponse.json({ error: safeErrorText(err.message) }, { status: safeErrorStatus(err.message) })
}

/** Rodzaj dokumentu w Moich dokumentach: nigdy faktura (stare faktury nie mogą trafić drugi raz do ksiąg). */
function documentTypeOf(itemKey: string | null): string {
  if (itemKey === 'polisy') return 'policy'
  if (itemKey && ['umowy_stale', 'leasingi', 'dane_spolki', 'pelnomocnictwa'].includes(itemKey)) return 'contract'
  if (itemKey === 'protokol') return 'protocol'
  return 'other'
}

export async function GET(request: NextRequest) {
  const companyId = request.nextUrl.searchParams.get('companyId')
  const g = await requireCompanyAccess(companyId, { view: 'documents' })
  if (g.error) return g.error
  const db = createServiceRoleClient()
  const [company, employees, items, files] = await Promise.all([
    db
      .from('companies')
      .select('name, legal_form, tax_form, accounting_records, vat_payer')
      .eq('id', companyId!)
      .maybeSingle(),
    db.from('employees').select('id', { count: 'exact', head: true }).eq('company_id', companyId!),
    db.from('data_migration_items').select('item_key, status, who, note, updated_at').eq('company_id', companyId!),
    db
      .from('data_migration_files')
      .select('id, document_id, file_name, file_size, kind_label, item_key, action_text, source, created_at')
      .eq('company_id', companyId!)
      .order('created_at', { ascending: false })
      .limit(500),
  ])
  if (items.error) return dbError(items.error)
  if (files.error) return dbError(files.error)
  const c = company.data
  // Akta pracowników i listy płac ze starego biura widzi tylko osoba z Kadrami (S3-N02)
  const seesHr = g.access.isSuperAdmin || g.access.permissions.includes('hr')
  const shownFiles = (files.data ?? []).filter(f => seesHr || !isHrMigrationItem(f.item_key as string | null))
  const scope = accountingScope(c ?? null)
  const profile: MigrationProfile = {
    known: scope.known,
    jdg: c?.legal_form === 'jdg',
    kpir: scope.kpir,
    ryczalt: scope.ryczalt,
    pelna: scope.pelna,
    cit: scope.cit,
    pit: scope.pit,
    vat: scope.vat,
  }
  return NextResponse.json(
    {
      companyName: c?.name ?? null,
      profile,
      hasEmployees: (employees.count ?? 0) > 0,
      items: items.data ?? [],
      files: shownFiles,
    },
    { headers: { 'Cache-Control': 'no-store' } },
  )
}

/** Pozycja dostaje „mam”, gdy była do sprawdzenia albo poproszona (nie zmieniamy „nie dotyczy” ustawionego ręcznie). */
async function markHave(companyId: string, itemKey: string, userId: string) {
  const db = createServiceRoleClient()
  const { data } = await db
    .from('data_migration_items')
    .select('status')
    .eq('company_id', companyId)
    .eq('item_key', itemKey)
    .maybeSingle()
  if (data && data.status === 'na') return
  await db.from('data_migration_items').upsert(
    {
      company_id: companyId,
      item_key: itemKey,
      status: 'have',
      updated_by: userId,
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'company_id,item_key' },
  )
}

export async function POST(request: NextRequest) {
  const fd = await request.formData().catch(() => null)
  const companyId = (fd?.get('companyId') as string | null) ?? null
  const g = await requireCompanyAccess(companyId, { view: 'documents', write: true })
  if (g.error) return g.error
  let file: File | null
  try {
    file = await formFile(fd, companyId)
  } catch (e) {
    if (e instanceof StagedFileError) return NextResponse.json({ error: e.message }, { status: 400 })
    throw e
  }
  if (!file) return apiError(400, 'file_choose')
  if (file.size > MAX_UPLOAD_BYTES)
    return NextResponse.json({ error: `${file.name}: plik jest za duży (maks. ${MAX_UPLOAD_MB} MB)` }, { status: 400 })

  if (file.size === 0) return NextResponse.json({ error: `${file.name}: plik jest pusty` }, { status: 400 })

  const bytes = new Uint8Array(await file.arrayBuffer())
  const mime = sniffMime(bytes) || mimeFromName(file.name) || file.type || 'application/octet-stream'
  const head = fileHead(file.name, bytes)

  // 1. Rozpoznanie po nazwie i treści; 2. gdy niepewne – AI (PDF, zdjęcia, tabele bez znanych nagłówków)
  let rec: Recognition = recognizeFile({ name: file.name, mime, head })
  let source: 'rules' | 'ai' = 'rules'

  // JPK / e-Deklaracja / UPO innej firmy (NIP w pliku ≠ NIP wybranej firmy): bez przypięcia do checklisty i ostrzeżenie.
  // Nie blokujemy – np. deklaracja wspólnika ma jego kod, nie spółki.
  const fileNip = fileTaxpayerNip(head)
  const { data: company } = fileNip
    ? await createServiceRoleClient().from('companies').select('nip').eq('id', companyId!).maybeSingle()
    : { data: null }
  const companyNip = String(company?.nip ?? '').replace(/\D/g, '')
  if (fileNip && hasCompanyCodeLength(companyNip) && fileNip !== companyNip) {
    rec = {
      label: `${rec.label} – код у файлі ${fileNip} (інша компанія?)`,
      itemKey: null,
      action: `Увага: у файлі код ${fileNip}, а в цієї компанії код ${companyNip}. Перевірте, чи це файл потрібної компанії. Якщо так (наприклад, декларація учасника), виберіть пункт у переліку вручну.`,
      confident: true,
    }
  }
  if (!rec.confident) {
    const ai = await recognizeWithAi({ companyId: companyId!, bytes, mime, text: head })
    if (ai && (ai.itemKey || !rec.itemKey)) {
      rec = ai.itemKey ? ai : { ...ai, itemKey: rec.itemKey, action: rec.action }
      source = 'ai'
    }
  }

  const db = createServiceRoleClient()
  // Plik do Moich dokumentów (ten sam plik dodany wcześniej – bez drugiej kopii)
  const sha = fileSha256(bytes)
  let documentId: string | null = (await findSameFile(companyId!, sha).catch(() => null))?.id ?? null
  if (!documentId) {
    const path = documentStoragePath({ companyId: companyId!, source: 'upload', fileName: file.name })
    let blobUrl: string
    try {
      blobUrl = (await putPrivateFile(path, file, mime)).url
    } catch (e) {
      console.error('[przeniesienie] upload', e)
      return NextResponse.json({ error: `${file.name}: nie udało się zapisać pliku` }, { status: 500 })
    }
    const now = new Date()
    const { data: doc, error } = await insertDocuments(db, {
      company_id: companyId!,
      file_sha256: sha,
      file_name: file.name,
      original_file_name: file.name,
      document_type: documentTypeOf(rec.itemKey),
      description: `Panel Bomba (ze starego biura): ${rec.label}`,
      file_path: path,
      file_url: blobUrl,
      mime_type: mime,
      file_size: file.size,
      // Archiwum od poprzedniego biura: nie trafia do kolejki nowych dokumentów do przejrzenia
      status: 'approved',
      uploaded_by: g.access.user.id,
      month: todayInCountry(now).slice(0, 7),
      is_test_data: false,
      test_batch_id: null,
      created_at: now.toISOString(),
      updated_at: now.toISOString(),
    })
      .select('id')
      .single()
    if (error && error.code === '23505') {
      documentId = (await findSameFile(companyId!, sha).catch(() => null))?.id ?? null
    } else if (error) {
      console.error('[przeniesienie] document insert', error)
      return NextResponse.json({ error: `${file.name}: nie udało się zapisać dokumentu` }, { status: 500 })
    } else {
      documentId = String(doc.id)
      await setFileSha256(documentId, sha).catch(() => null)
    }
  }

  const { data: row, error: e2 } = await db
    .from('data_migration_files')
    .insert({
      company_id: companyId!,
      document_id: documentId,
      file_name: file.name.slice(0, 300),
      file_size: file.size,
      kind_label: rec.label.slice(0, 200),
      item_key: rec.itemKey,
      action_text: rec.action.slice(0, 1000),
      source,
      created_by: g.access.user.id,
    })
    .select('id, document_id, file_name, file_size, kind_label, item_key, action_text, source, created_at')
    .single()
  if (e2) return dbError(e2)
  if (rec.itemKey) await markHave(companyId!, rec.itemKey, g.access.user.id)
  return NextResponse.json({ file: row, confident: rec.confident })
}

export async function PATCH(request: NextRequest) {
  const b = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const companyId = typeof b.company_id === 'string' ? b.company_id : null
  const g = await requireCompanyAccess(companyId, { view: 'documents', write: true })
  if (g.error) return g.error
  const db = createServiceRoleClient()
  const itemKey = typeof b.item_key === 'string' && ITEM_BY_KEY[b.item_key] ? b.item_key : null

  // Zmiana pozycji pliku (człowiek poprawia rozpoznanie)
  if (typeof b.file_id === 'string') {
    const { data, error } = await db
      .from('data_migration_files')
      .update({ item_key: itemKey, action_text: defaultAction(itemKey), source: 'user' })
      .eq('id', b.file_id)
      .eq('company_id', companyId!)
      .select('id, document_id, file_name, file_size, kind_label, item_key, action_text, source, created_at')
      .maybeSingle()
    if (error) return dbError(error)
    if (!data) return NextResponse.json({ error: 'Nie ma takiego pliku' }, { status: 404 })
    if (itemKey) await markHave(companyId!, itemKey, g.access.user.id)
    return NextResponse.json({ file: data })
  }

  if (!itemKey) return NextResponse.json({ error: 'Nieznana pozycja' }, { status: 400 })
  const row: Record<string, unknown> = {
    company_id: companyId,
    item_key: itemKey,
    updated_by: g.access.user.id,
    updated_at: new Date().toISOString(),
  }
  if ('status' in b) {
    if (!MIGRATION_STATUSES.includes(b.status as MigrationStatus))
      return NextResponse.json({ error: 'Nieznany stan' }, { status: 400 })
    row.status = b.status
  }
  if ('who' in b) {
    if (b.who !== null && !MIGRATION_WHO.includes(b.who as MigrationWho))
      return NextResponse.json({ error: 'Nieznany wybór' }, { status: 400 })
    row.who = b.who
  }
  if ('note' in b) row.note = typeof b.note === 'string' ? b.note.trim().slice(0, 2000) || null : null
  const { data, error } = await db
    .from('data_migration_items')
    .upsert(row, { onConflict: 'company_id,item_key' })
    .select('item_key, status, who, note, updated_at')
    .single()
  if (error) return dbError(error)
  return NextResponse.json({ item: data })
}

export async function DELETE(request: NextRequest) {
  const companyId = request.nextUrl.searchParams.get('companyId')
  const fileId = request.nextUrl.searchParams.get('fileId')
  const g = await requireCompanyAccess(companyId, { view: 'documents', write: true })
  if (g.error) return g.error
  if (!fileId) return apiError(400, 'file_missing')
  const { error } = await createServiceRoleClient()
    .from('data_migration_files')
    .delete()
    .eq('id', fileId)
    .eq('company_id', companyId!)
  if (error) return dbError(error)
  return NextResponse.json({ ok: true })
}

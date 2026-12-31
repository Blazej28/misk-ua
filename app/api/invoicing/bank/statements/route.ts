import { apiError } from '@/lib/http/api-errors'
import { after, NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { dbError, guardCompany } from '@/lib/invoicing/api-guard'
import { isCompanyAccountant } from '@/lib/braki/server'
import { todayInPoland } from '@/lib/insurance/reminders'
import { accountId } from '@/lib/bank/accounts'
import { accountantSeesAccount, accountantSeesByDefault, bankVisibility } from '@/lib/bank/accountant-visibility'
import { ACCOUNT_COLS, accountsWithStatement, closeStatementNotices } from '@/lib/bank/statement-files'
import {
  accountShort,
  isMonth,
  monthToRemind,
  remindsFor,
  statementAccount,
  type StatementAccount,
} from '@/lib/bank/statement-files-core'
import { insertDocuments } from '@/lib/documents/store'
import { documentStoragePath } from '@/lib/documents/ingest'
import { deleteBlobQuietly, fileSha256, findSameFile } from '@/lib/documents/file-hash'
import { notifyAccountantsNewDocuments } from '@/lib/documents/flow-server'
import { sniffMime } from '@/lib/files/mime'
import { putPrivateFile } from '@/lib/storage/private-blob'
import { formFile, StagedFileError } from '@/lib/storage/upload-staging'
import { MAX_UPLOAD_BYTES, MAX_UPLOAD_MB } from '@/lib/storage/upload-limits'
import { shiftMonth } from '@/lib/months'
import { safeErrorText } from '@/lib/security/safe-error'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

const UUID = /^[0-9a-f-]{36}$/i
const FILE_TYPES = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp']

type FileRow = {
  id: string
  bank_account_id: string
  created_at: string
  documents: { company_id: string; file_name: string; file_url: string | null } | null
}

/**
 * GET /api/invoicing/bank/statements?company_id[&month=RRRR-MM] – wyciągi z banku (oryginalne pliki) za miesiąc
 * (domyślnie poprzedni): każdy rachunek firmy z plikami albo bez. missing = o ile rachunków program dziś przypomina.
 * Rachunek ukryty przed księgową („Pokaż księgowej ten rachunek” = nie) nie jest na liście.
 */
export async function GET(request: NextRequest) {
  const companyId = request.nextUrl.searchParams.get('company_id')
  const g = await guardCompany(companyId, undefined, 'bank')
  if (g.error) return g.error
  const today = todayInPoland()
  const wanted = request.nextUrl.searchParams.get('month')
  const month = isMonth(wanted) ? wanted : shiftMonth(today.slice(0, 7), -1)
  const db = createServiceRoleClient()
  const [acc, files, reminders, vis, accountant] = await Promise.all([
    db.from('company_bank_accounts').select(ACCOUNT_COLS).eq('company_id', companyId!).order('created_at'),
    db
      .from('bank_statement_files')
      .select('id, bank_account_id, created_at, documents!inner(company_id, file_name, file_url)')
      .eq('company_id', companyId!)
      .eq('month', month)
      .order('created_at'),
    db
      .from('bank_statement_reminders')
      .select('bank_account_id, sent_on')
      .eq('company_id', companyId!)
      .eq('month', month)
      .order('sent_on', { ascending: false }),
    bankVisibility(companyId!, g.access),
    isCompanyAccountant(g.user, companyId!),
  ])
  const failed = acc.error ?? files.error ?? reminders.error
  if (failed) return dbError(failed.message)
  const list = ((acc.data ?? []) as StatementAccount[]).filter(statementAccount)
  const docs = ((files.data ?? []) as unknown as FileRow[]).filter(f => f.documents?.company_id === companyId)
  const reminded = new Map<string, string>()
  for (const r of reminders.data ?? [])
    if (!reminded.has(r.bank_account_id)) reminded.set(r.bank_account_id, String(r.sent_on))
  const reminding = monthToRemind(today) === month
  const accounts = list.map(a => ({
    id: a.id,
    label: accountShort(a),
    // Księgowa bez wglądu w operacje rachunku (domyślnie w JDG) pobiera tylko wyciąg wgrany dla niej przez klienta
    operations: vis.sees(a.id),
    reminder: a.statement_reminder !== false,
    // Program dziś o niego przypomina (brak wyciągu za poprzedni miesiąc)
    due: reminding && remindsFor(a, month) && !docs.some(f => f.bank_account_id === a.id),
    reminded_on: reminded.get(a.id) ?? null,
    files: docs
      .filter(f => f.bank_account_id === a.id)
      .map(f => ({ id: f.id, name: f.documents!.file_name, url: f.documents!.file_url, created_at: f.created_at })),
  }))
  return NextResponse.json({
    month,
    accounts,
    accountant,
    can_write: g.access.isSuperAdmin || (g.access.role !== 'viewer' && g.access.permissions.includes('bank')),
    missing: accounts.filter(a => a.due).length,
  })
}

/**
 * POST (multipart) company_id, month, file i bank_account_id albo account (numer z pliku) – wgranie wyciągu z banku.
 * Plik trafia do Moich dokumentów (rodzaj „Wyciąg bankowy”), bez odczytu przez SI, a księgowa dostaje powiadomienie.
 * auto=1: dołączany sam po imporcie operacji z PDF – tylko gdy księgowa i tak widzi ten rachunek.
 */
export async function POST(request: NextRequest) {
  const fd = await request.formData().catch(() => null)
  const companyId = String(fd?.get('company_id') ?? '')
  const g = await guardCompany(companyId, 'bank', undefined, undefined, true)
  if (g.error) return g.error
  const month = fd?.get('month')
  if (!isMonth(month) || month > todayInPoland().slice(0, 7)) return apiError(400, 'invalid_month')

  const db = createServiceRoleClient()
  const { data: accs, error: accErr } = await db
    .from('company_bank_accounts')
    .select(ACCOUNT_COLS)
    .eq('company_id', companyId)
  if (accErr) return dbError(accErr.message)
  const number = accountId(String(fd?.get('account') ?? ''))
  const wanted = String(fd?.get('bank_account_id') ?? '')
  const acc = ((accs ?? []) as StatementAccount[])
    .filter(statementAccount)
    .find(a => (number ? accountId(a.account_number) === number : a.id === wanted))
  if (!acc) return apiError(404, 'account_not_found')
  if (fd?.get('auto') === '1') {
    const { data: company } = await db.from('companies').select('*').eq('id', companyId).maybeSingle()
    if (!accountantSeesAccount(acc.accountant_access, accountantSeesByDefault(company)))
      return NextResponse.json({ ok: true, skipped: true })
  }

  let file: File | null
  try {
    file = await formFile(fd, companyId)
  } catch (e) {
    if (e instanceof StagedFileError) return NextResponse.json({ error: safeErrorText(e.message) }, { status: 400 })
    throw e
  }
  if (!file) return apiError(400, 'file_missing')
  if (file.size > MAX_UPLOAD_BYTES)
    return NextResponse.json({ error: `Plik jest za duży (maks. ${MAX_UPLOAD_MB} MB)` }, { status: 400 })
  const bytes = new Uint8Array(await file.arrayBuffer())
  const mime = sniffMime(bytes)
  if (!mime || !FILE_TYPES.includes(mime))
    return NextResponse.json(
      { error: 'Wgraj wyciąg z banku jako PDF (albo zdjęcie JPG lub PNG). Plik MT940 lub CSV wgraj polem niżej.' },
      { status: 400 },
    )

  const sha = fileSha256(bytes)
  let documentId = (await findSameFile(companyId, sha))?.id ?? null
  if (!documentId) {
    const path = documentStoragePath({ companyId, source: 'upload', fileName: file.name })
    let blob: { pathname: string; url: string }
    try {
      blob = await putPrivateFile(path, Buffer.from(bytes), mime)
    } catch (e) {
      console.error('[bank statements] zapis pliku:', (e as Error).message)
      return NextResponse.json({ error: 'Nie udało się przesłać pliku.' }, { status: 502 })
    }
    const { data, error } = await insertDocuments(db, {
      company_id: companyId,
      file_name: file.name,
      original_file_name: file.name,
      document_type: 'bank_statement',
      description: `Wyciąg z banku: ${accountShort(acc)}, ${month.slice(5)}.${month.slice(0, 4)}`,
      file_path: path,
      file_url: blob.url,
      mime_type: mime,
      file_size: bytes.length,
      file_sha256: sha,
      status: 'received',
      source: 'upload',
      uploaded_by: g.user.id,
      month,
      is_test_data: false,
    })
      .select('id')
      .single()
    if (error || !data) {
      await deleteBlobQuietly(blob.pathname)
      // Ten sam plik wysłany równocześnie drugi raz: używamy dokumentu, który zapisał się pierwszy
      documentId = error?.code === '23505' ? ((await findSameFile(companyId, sha))?.id ?? null) : null
      if (!documentId) return dbError(error?.message ?? 'Nie udało się zapisać dokumentu')
    } else {
      documentId = String(data.id)
      after(() => notifyAccountantsNewDocuments({ companyId, actorId: g.user.id, source: 'upload', name: file.name }))
    }
  }
  const { error } = await db
    .from('bank_statement_files')
    .upsert(
      { company_id: companyId, bank_account_id: acc.id, month, document_id: documentId, created_by: g.user.id },
      { onConflict: 'bank_account_id,month,document_id', ignoreDuplicates: true },
    )
  if (error) return dbError(error.message)

  // Komplet za miesiąc, o który przypominamy: przypomnienie znika z dzwonka od razu
  if (month === monthToRemind(todayInPoland())) {
    const have = await accountsWithStatement(month, companyId).catch(() => null)
    if (have && !(accs as StatementAccount[]).some(a => remindsFor(a, month) && !have.has(a.id)))
      await closeStatementNotices(companyId)
  }
  return NextResponse.json({ ok: true, account: accountShort(acc) })
}

/** PATCH { company_id, bank_account_id, reminder: boolean } – „Nie przypominaj” / „Przypominaj” o wyciągu z rachunku. */
export async function PATCH(request: NextRequest) {
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const companyId = String(body.company_id ?? '')
  const g = await guardCompany(companyId, 'bank', undefined, undefined, true)
  if (g.error) return g.error
  const id = String(body.bank_account_id ?? '')
  if (!UUID.test(id) || typeof body.reminder !== 'boolean') return apiError(400, 'invalid_data')
  const { data, error } = await createServiceRoleClient()
    .from('company_bank_accounts')
    .update({ statement_reminder: body.reminder })
    .eq('id', id)
    .eq('company_id', companyId)
    .or('accountant_access.is.null,accountant_access.eq.true')
    .select('id')
  if (error) return dbError(error.message)
  if (!data?.length) return apiError(404, 'account_not_found')
  return NextResponse.json({ ok: true })
}

/** DELETE ?company_id&id – odpina plik od miesiąca (pomyłka); dokument zostaje w Moich dokumentach. */
export async function DELETE(request: NextRequest) {
  const companyId = request.nextUrl.searchParams.get('company_id')
  const g = await guardCompany(companyId, 'bank', undefined, undefined, true)
  if (g.error) return g.error
  const id = request.nextUrl.searchParams.get('id') ?? ''
  if (!UUID.test(id)) return apiError(400, 'invalid_data')
  const { data, error } = await createServiceRoleClient()
    .from('bank_statement_files')
    .delete()
    .eq('id', id)
    .eq('company_id', companyId!)
    .select('id')
  if (error) return dbError(error.message)
  if (!data?.length) return apiError(404, 'item_not_found')
  return NextResponse.json({ ok: true })
}

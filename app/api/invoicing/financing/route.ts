import { FIN_T } from '@/lib/financing/financing-texts'
import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { guardCompany, dbError } from '@/lib/invoicing/api-guard'
import { FINANCING_KINDS, LENDER_TYPES, MAX_FINANCING_FILES } from '@/lib/financing/core'
import {
  FINANCING_BUCKET,
  deleteFinancing,
  financingById,
  isMissingFinancing,
  loadFinancing,
  pinTxs,
  unpinTx,
} from '@/lib/financing/store'
import { bankVisibility } from '@/lib/bank/accountant-visibility'
import { safeErrorText } from '@/lib/security/safe-error'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

const NO_TABLE = 'Brak tabel pożyczek w bazie. Uruchom migrację 200 „pożyczki i użyczenia”.'
const MAX_BYTES = 20 * 1024 * 1024
const isDate = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v)
const num = (v: unknown) => {
  if (v === null || v === undefined || String(v).trim() === '') return null
  const n = Number(String(v).replace(',', '.').replace(/\s/g, ''))
  return Number.isFinite(n) ? Math.round(n * 1000) / 1000 : null
}
const text = (v: unknown, max = 300) => (typeof v === 'string' ? v.trim().slice(0, max) || null : null)
const safeName = (n: string) =>
  n
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-zA-Z0-9._-]+/g, '_')
    .slice(-120) || 'umowa.pdf'

const fail = (e: unknown) => {
  const msg = (e as Error).message
  if (isMissingFinancing(msg)) return NextResponse.json({ error: FIN_T.api.noTable }, { status: 503 })
  return dbError(msg)
}

/** GET /api/invoicing/financing?company_id[&file_id=…] — rejestr pożyczek i użyczeń, nieprzypięte wpływy; z file_id: adres pobrania pliku umowy. */
export async function GET(request: NextRequest) {
  const p = request.nextUrl.searchParams
  const companyId = p.get('company_id')
  const g = await guardCompany(companyId, undefined, 'bank')
  if (g.error) return g.error
  try {
    const fileId = p.get('file_id')
    if (fileId) {
      const db = createServiceRoleClient()
      const { data: f } = await db
        .from('company_financing_files')
        .select('storage_path')
        .eq('id', fileId)
        .eq('company_id', companyId!)
        .maybeSingle()
      if (!f) return NextResponse.json({ error: FIN_T.api.fileNotFound }, { status: 404 })
      const { data, error } = await db.storage.from(FINANCING_BUCKET).createSignedUrl(f.storage_path as string, 300)
      if (error || !data)
        return NextResponse.json({ error: safeErrorText(error?.message) ?? FIN_T.api.fileFail }, { status: 500 })
      return NextResponse.json({ url: data.signedUrl })
    }
    return NextResponse.json(await loadFinancing(companyId!, await bankVisibility(companyId!, g.access)))
  } catch (e) {
    return fail(e)
  }
}

/**
 * POST /api/invoicing/financing — body { company_id, action, … }
 *  - save: nowy / zmieniony wpis (id?, kind, lender_type, lender_name, lender_nip, match_hint, agreed_amount, interest_rate, start_date, repay_date, notes, tx_ids?)
 *  - delete: usunięcie wpisu (id) — przypięte operacje wracają do nierozliczonych
 *  - pin: przypięcie operacji (id, tx_ids[]); unpin: odpięcie (tx_id)
 *  - prepare: adres wysyłki pliku umowy (id, file_name, size); add_file: zapis pliku (id, path, file_name, mime_type, size); remove_file (file_id)
 */
export async function POST(request: NextRequest) {
  const b = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const companyId = typeof b.company_id === 'string' ? b.company_id : null
  const g = await guardCompany(companyId, 'bank', undefined, undefined, true)
  if (g.error) return g.error
  const db = createServiceRoleClient()
  const action = String(b.action ?? '')
  const txIds = Array.isArray(b.tx_ids) ? b.tx_ids.filter((x): x is string => typeof x === 'string').slice(0, 500) : []
  try {
    if (action === 'save') {
      const kind = FINANCING_KINDS.some(k => k.key === b.kind) ? b.kind : 'loan'
      const lenderType = LENDER_TYPES.some(k => k.key === b.lender_type) ? b.lender_type : 'company'
      const lenderName = text(b.lender_name, 200)
      if (!lenderName) return NextResponse.json({ error: FIN_T.errName }, { status: 400 })
      const fields = {
        kind,
        lender_type: lenderType,
        lender_name: lenderName,
        lender_nip: text(b.lender_nip, 20)?.replace(/[^\dA-Za-z]/g, '') || null,
        match_hint: text(b.match_hint, 100),
        agreed_amount: num(b.agreed_amount),
        interest_rate: num(b.interest_rate),
        start_date: isDate(b.start_date) ? b.start_date : null,
        repay_date: isDate(b.repay_date) ? b.repay_date : null,
        notes: text(b.notes, 2000),
        updated_at: new Date().toISOString(),
      }
      let id = typeof b.id === 'string' ? b.id : null
      if (id) {
        if (!(await financingById(db, companyId!, id)))
          return NextResponse.json({ error: FIN_T.api.notFound }, { status: 404 })
        const { error } = await db.from('company_financing').update(fields).eq('id', id).eq('company_id', companyId!)
        if (error) throw new Error(error.message)
      } else {
        const { data, error } = await db
          .from('company_financing')
          .insert({ ...fields, company_id: companyId, created_by: g.user.id })
          .select('id')
          .single()
        if (error) throw new Error(error.message)
        id = data.id as string
      }
      const pinned = txIds.length
        ? await pinTxs(db, companyId!, id!, txIds, await bankVisibility(companyId!, g.access))
        : 0
      return NextResponse.json({ ok: true, id, pinned })
    }

    if (action === 'delete') {
      const id = typeof b.id === 'string' ? b.id : ''
      if (!(await financingById(db, companyId!, id))) return apiError(404, 'entry_not_found')
      await deleteFinancing(db, companyId!, id)
      return NextResponse.json({ ok: true })
    }

    if (action === 'pin') {
      const id = typeof b.id === 'string' ? b.id : ''
      if (!(await financingById(db, companyId!, id)))
        return NextResponse.json({ error: FIN_T.api.notFound }, { status: 404 })
      if (!txIds.length) return NextResponse.json({ error: FIN_T.api.chooseTx }, { status: 400 })
      return NextResponse.json({
        ok: true,
        pinned: await pinTxs(db, companyId!, id, txIds, await bankVisibility(companyId!, g.access)),
      })
    }

    if (action === 'unpin') {
      const txId = typeof b.tx_id === 'string' ? b.tx_id : ''
      if (!txId) return NextResponse.json({ error: FIN_T.api.noTx }, { status: 400 })
      await unpinTx(db, companyId!, txId)
      return NextResponse.json({ ok: true })
    }

    if (action === 'prepare' || action === 'add_file') {
      const id = typeof b.id === 'string' ? b.id : ''
      if (!(await financingById(db, companyId!, id)))
        return NextResponse.json({ error: FIN_T.api.notFound }, { status: 404 })
      if (Number(b.size ?? 0) > MAX_BYTES) return NextResponse.json({ error: FIN_T.errFileSize }, { status: 400 })
      const { count } = await db
        .from('company_financing_files')
        .select('id', { count: 'exact', head: true })
        .eq('financing_id', id)
      if ((count ?? 0) >= MAX_FINANCING_FILES)
        return NextResponse.json({ error: FIN_T.api.tooManyFiles(MAX_FINANCING_FILES) }, { status: 400 })
      const prefix = `pozyczki/${companyId}/${id}/`
      if (action === 'prepare') {
        const path = prefix + crypto.randomUUID().slice(0, 8) + '/' + safeName(String(b.file_name ?? 'umowa.pdf'))
        const { data, error } = await db.storage.from(FINANCING_BUCKET).createSignedUploadUrl(path)
        if (error || !data)
          return NextResponse.json({ error: safeErrorText(error?.message) ?? FIN_T.api.prepareFail }, { status: 500 })
        return NextResponse.json({ path: data.path, token: data.token })
      }
      const path = typeof b.path === 'string' ? b.path : ''
      if (!path.startsWith(prefix) || path.includes('..'))
        return NextResponse.json({ error: FIN_T.api.badPath }, { status: 400 })
      const { error } = await db.from('company_financing_files').insert({
        financing_id: id,
        company_id: companyId,
        storage_path: path,
        file_name: String(b.file_name ?? 'umowa').slice(0, 200),
        mime_type: typeof b.mime_type === 'string' ? b.mime_type.slice(0, 100) : null,
        size_bytes: Number(b.size ?? 0) || null,
        created_by: g.user.id,
      })
      if (error) throw new Error(error.message)
      return NextResponse.json({ ok: true })
    }

    if (action === 'remove_file') {
      const fileId = typeof b.file_id === 'string' ? b.file_id : ''
      const { data: f } = await db
        .from('company_financing_files')
        .select('id, storage_path')
        .eq('id', fileId)
        .eq('company_id', companyId!)
        .maybeSingle()
      if (!f) return NextResponse.json({ error: FIN_T.api.fileNotFound }, { status: 404 })
      await db.storage
        .from(FINANCING_BUCKET)
        .remove([f.storage_path as string])
        .catch(() => null)
      const { error } = await db.from('company_financing_files').delete().eq('id', fileId)
      if (error) throw new Error(error.message)
      return NextResponse.json({ ok: true })
    }

    return NextResponse.json({ error: FIN_T.api.unknownAction }, { status: 400 })
  } catch (e) {
    return fail(e)
  }
}

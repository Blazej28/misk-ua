import { NextRequest, NextResponse } from 'next/server'
import { jsonError, requireCompanyAccess } from '@/lib/auth/company-access'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { safeErrorStatus, safeErrorText } from '@/lib/security/safe-error'
import { analyzeDocument } from '@/lib/documents/analyze'
import { documentFileBytes } from '@/lib/documents/photo-purchase'
import { contentMime } from '@/lib/files/mime'
import { cleanLicenseInput, type LicenseInputError } from '@/lib/licenses/core'
import { createLicense, deleteLicense, licenseFromDocument, listLicenses, updateLicense } from '@/lib/licenses/store'
import { LT } from '@/lib/licenses/texts'

export const dynamic = 'force-dynamic'
export const maxDuration = 120
const NO_STORE = { headers: { 'Cache-Control': 'no-store' } }
const READABLE = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp']
const UUID = /^[0-9a-f-]{36}$/i
/** Rodzaje, które przy „Uzupełnij” / „Co z tym zrobić?” zmieniają się na „Licencja” (faktury i paragony zostają sobą). */
const RETYPE_TO_LICENSE = ['other', 'non_accounting', 'unreadable', 'contract', 'license']

const inputError = (e: LicenseInputError) =>
  jsonError(400, e === 'name' ? LT.errName : e === 'order' ? LT.errOrder : LT.errDates)

/**
 * Licencje firmy (Moje dokumenty → zakładka „Licencje”). Uprawnienie „Dokumenty”; pracownik (tylko swoje dokumenty) – bez dostępu.
 * GET ?company_id – licencje + pliki z rodzajem „Licencja” bez danych.
 * POST { company_id, name, type, number, issuer, valid_from, valid_until, notes } – nowa licencja bez pliku;
 * POST { company_id, document_id, license_id? } – licencja z dokumentu z Moich dokumentów (MiSKa odczytuje plik).
 * PATCH { company_id, id, …pola, document_id? } – zmiana danych / pliku. DELETE ?company_id&id – usunięcie (plik zostaje).
 */
export async function GET(request: NextRequest) {
  const companyId = request.nextUrl.searchParams.get('company_id')
  const g = await requireCompanyAccess(companyId, { permission: 'documents' })
  if (g.error) return g.error
  try {
    const r = await listLicenses(createServiceRoleClient(), companyId!)
    return NextResponse.json(r, NO_STORE)
  } catch (e) {
    return NextResponse.json({ error: safeErrorText(e) }, { status: safeErrorStatus(e) })
  }
}

export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null
  const companyId = typeof body?.company_id === 'string' ? body.company_id : null
  const g = await requireCompanyAccess(companyId, { permission: 'documents', write: true })
  if (g.error) return g.error
  if (g.access.previewBy ?? g.access.user.previewBy) return jsonError(403, LT.preview)
  const db = createServiceRoleClient()
  try {
    if (typeof body?.document_id === 'string') {
      if (!UUID.test(body.document_id)) return jsonError(400, LT.badId)
      const { data: doc } = await db
        .from('documents')
        .select(
          'id, company_id, file_name, original_file_name, description, file_path, file_url, mime_type, document_type',
        )
        .eq('id', body.document_id)
        .eq('company_id', companyId!)
        .maybeSingle()
      if (!doc) return jsonError(404, LT.docNotFound)
      // MiSKa czyta plik (PDF albo zdjęcie); nieczytelny plik – licencja z nazwy pliku, resztę uzupełni użytkownik
      let ai = null
      const file = await documentFileBytes(doc)
      if (file) {
        const mime = contentMime(
          READABLE.includes(doc.mime_type ?? '') ? doc.mime_type : file.mime,
          file.bytes,
          READABLE,
        )
        if (READABLE.includes(mime)) {
          const { data: company } = await db.from('companies').select('name, nip').eq('id', companyId!).maybeSingle()
          const analysis = await analyzeDocument({
            file: { bytes: file.bytes, mime, name: String(doc.original_file_name || doc.file_name || 'license') },
            company: { name: company?.name ?? '', nip: company?.nip ?? null },
            hint: [doc.file_name, doc.description, LT.aiHint],
            companyId,
            userId: g.access.user.id,
          })
          ai = analysis.license ?? null
        }
      }
      const r = await licenseFromDocument(db, {
        companyId: companyId!,
        documentId: String(doc.id),
        fileName: String(doc.original_file_name || doc.file_name || ''),
        ai,
        licenseId: typeof body.license_id === 'string' && UUID.test(body.license_id) ? body.license_id : null,
        userId: g.access.user.id,
      })
      if (!r) return jsonError(500, LT.errSave)
      if (RETYPE_TO_LICENSE.includes(String(doc.document_type)) && doc.document_type !== 'license')
        await db
          .from('documents')
          .update({ document_type: 'license', updated_at: new Date().toISOString() })
          .eq('id', doc.id)
      return NextResponse.json({ ok: true, license: r.license, message: r.message, created: r.created })
    }
    const c = cleanLicenseInput(body ?? {})
    if (!c.ok) return inputError(c.error)
    const r = await createLicense(db, { companyId: companyId!, input: c.value, createdBy: g.access.user.id })
    return NextResponse.json({ ok: true, ...r })
  } catch (e) {
    return NextResponse.json({ error: safeErrorText(e) }, { status: safeErrorStatus(e) })
  }
}

export async function PATCH(request: NextRequest) {
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null
  const companyId = typeof body?.company_id === 'string' ? body.company_id : null
  const g = await requireCompanyAccess(companyId, { permission: 'documents', write: true })
  if (g.error) return g.error
  if (g.access.previewBy ?? g.access.user.previewBy) return jsonError(403, LT.preview)
  const id = typeof body?.id === 'string' ? body.id : ''
  if (!UUID.test(id)) return jsonError(400, LT.badId)
  const c = cleanLicenseInput(body ?? {})
  if (!c.ok) return inputError(c.error)
  const db = createServiceRoleClient()
  try {
    let documentId: string | null | undefined
    if (typeof body?.document_id === 'string') {
      if (!UUID.test(body.document_id)) return jsonError(400, LT.badId)
      const { data: doc } = await db
        .from('documents')
        .select('id')
        .eq('id', body.document_id)
        .eq('company_id', companyId!)
        .maybeSingle()
      if (!doc) return jsonError(404, LT.docNotFound)
      documentId = String(doc.id)
    }
    const r = await updateLicense(db, companyId!, id, c.value, { documentId, userId: g.access.user.id })
    if (r === 'not_found') return jsonError(404, LT.notFound)
    return NextResponse.json({ ok: true, ...r })
  } catch (e) {
    return NextResponse.json({ error: safeErrorText(e) }, { status: safeErrorStatus(e) })
  }
}

export async function DELETE(request: NextRequest) {
  const sp = request.nextUrl.searchParams
  const companyId = sp.get('company_id')
  const g = await requireCompanyAccess(companyId, { permission: 'documents', write: true })
  if (g.error) return g.error
  if (g.access.previewBy ?? g.access.user.previewBy) return jsonError(403, LT.preview)
  const id = sp.get('id') ?? ''
  if (!UUID.test(id)) return jsonError(400, LT.badId)
  try {
    const ok = await deleteLicense(createServiceRoleClient(), companyId!, id)
    if (!ok) return jsonError(404, LT.notFound)
    return NextResponse.json({ ok: true })
  } catch (e) {
    return NextResponse.json({ error: safeErrorText(e) }, { status: safeErrorStatus(e) })
  }
}

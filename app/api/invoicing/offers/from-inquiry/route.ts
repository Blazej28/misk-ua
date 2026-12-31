import { apiError } from '@/lib/http/api-errors'
import crypto from 'crypto'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { guardCompany, dbError } from '@/lib/invoicing/api-guard'
import {
  createOfferFromInquiry,
  inquiryMime,
  loadCatalog,
  MAX_FILES,
  readInquiry,
  type InquiryFile,
} from '@/lib/invoicing/offer-ai'
import { loadSynonyms } from '@/lib/invoicing/offer-synonyms'
import { loadCostingSettings } from '@/lib/invoicing/costing-store'
import { safeErrorText } from '@/lib/security/safe-error'

export const dynamic = 'force-dynamic'
export const maxDuration = 300

const BUCKET = 'invoice-attachments'
const MAX_BYTES = 20 * 1024 * 1024

const safeName = (name: string) =>
  name
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^\w.-]+/g, '_')
    .slice(-100) || 'zapytanie'

/**
 * POST /api/invoicing/offers/from-inquiry — szkic oferty z zapytania ofertowego (AI).
 *  krok 1 (gdy jest plik): { action: 'prepare', company_id, file_name, size } → { path, token } (wysyłka prosto do magazynu)
 *  krok 2: { action: 'read', company_id, text?, files?: [{ path, file_name, mime_type }] } → { id, number, matched, to_price, … }
 *          (starszy zapis z jednym plikiem: path?, file_name?, mime_type?)
 * Powstaje tylko szkic; do klienta nic nie wychodzi.
 */
export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const companyId = typeof body.company_id === 'string' ? body.company_id : null
  const g = await guardCompany(companyId, 'invoices', undefined, 'offers', true)
  if (g.error) return g.error
  const supabase = createServiceRoleClient()
  const prefix = `${companyId}/inquiry-uploads/`

  if (body.action === 'prepare') {
    const size = Number(body.size ?? 0)
    if (size > MAX_BYTES) return apiError(400, 'file_max_20mb')
    const path = prefix + crypto.randomUUID().slice(0, 8) + '/' + safeName(String(body.file_name ?? 'zapytanie'))
    const { data, error } = await supabase.storage.from(BUCKET).createSignedUploadUrl(path)
    if (error || !data) return dbError(error?.message ?? 'Nie udało się przygotować wysyłki')
    return NextResponse.json({ path: data.path, token: data.token })
  }

  if (body.action === 'read') {
    const text = typeof body.text === 'string' ? body.text : ''
    const raw = Array.isArray(body.files)
      ? (body.files as Record<string, unknown>[])
      : typeof body.path === 'string' && body.path
        ? [{ path: body.path, file_name: body.file_name, mime_type: body.mime_type }]
        : []
    const refs = raw
      .filter(f => f && typeof f.path === 'string' && f.path)
      .map(f => ({
        path: String(f.path),
        name: String(f.file_name ?? 'zapytanie').slice(0, 200),
        mimeIn: String(f.mime_type ?? ''),
      }))
    const paths = refs.map(r => r.path)
    const cleanup = () =>
      paths.length
        ? supabase.storage
            .from(BUCKET)
            .remove(paths)
            .then(
              () => undefined,
              () => undefined,
            )
        : Promise.resolve()
    if (refs.some(r => !r.path.startsWith(prefix) || r.path.includes('..'))) {
      return apiError(400, 'file_path_invalid')
    }
    if (refs.length > MAX_FILES) {
      await cleanup()
      return NextResponse.json({ error: `Dodaj najwyżej ${MAX_FILES} załączników naraz` }, { status: 400 })
    }
    const files: InquiryFile[] = []
    try {
      for (const r of refs) {
        const mime = inquiryMime(r.mimeIn, r.name)
        if (!mime) {
          return NextResponse.json(
            {
              error: `Plik „${r.name}”: dodaj go jako PDF, zdjęcie, Word (.docx), Excel (.xlsx), e-mail (.msg, .eml) albo plik tekstowy`,
            },
            { status: 400 },
          )
        }
        const { data: blob, error: dlErr } = await supabase.storage.from(BUCKET).download(r.path)
        if (dlErr || !blob) return dbError(dlErr?.message ?? `Nie znaleziono pliku „${r.name}”`)
        files.push({ bytes: new Uint8Array(await blob.arrayBuffer()), mime, name: r.name })
      }
    } finally {
      await cleanup()
    }
    if (!text.trim() && !files.length)
      return NextResponse.json({ error: 'Wklej treść zapytania albo dodaj załącznik' }, { status: 400 })

    const [{ data: company }, catalog, synonyms, costing] = await Promise.all([
      supabase.from('companies').select('name, nip').eq('id', companyId!).maybeSingle(),
      loadCatalog(companyId!),
      loadSynonyms(companyId!),
      loadCostingSettings(companyId!),
    ])
    const reading = await readInquiry({
      text,
      files,
      company: { name: company?.name ?? '', nip: company?.nip ?? null },
      companyId: companyId!,
      catalog,
      synonyms,
      costing,
    })
    if ('error' in reading) return NextResponse.json({ error: reading.error }, { status: 422 })
    if (!reading.items.length) {
      return NextResponse.json(
        { error: 'Nie znalazłem w zapytaniu prac do wyceny. Sprawdź treść albo załącznik.' },
        { status: 422 },
      )
    }
    const draft = await createOfferFromInquiry({ companyId: companyId!, userId: g.user.id, reading })
    if ('error' in draft) return NextResponse.json({ error: draft.error }, { status: 400 })
    return NextResponse.json(draft)
  }

  return apiError(400, 'unknown_operation')
}

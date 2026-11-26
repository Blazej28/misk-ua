import crypto from 'crypto'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { guardCompany, dbError } from '@/lib/invoicing/api-guard'
import { createOfferFromInquiry, inquiryMime, loadCatalog, readInquiry } from '@/lib/invoicing/offer-ai'
import { loadSynonyms } from '@/lib/invoicing/offer-synonyms'
import { loadCostingSettings } from '@/lib/invoicing/costing-store'

export const dynamic = 'force-dynamic'
export const maxDuration = 120

const BUCKET = 'invoice-attachments'
const MAX_BYTES = 20 * 1024 * 1024

const safeName = (name: string) =>
  name.normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^\w.-]+/g, '_').slice(-100) || 'zapytanie'

/**
 * POST /api/invoicing/offers/from-inquiry — szkic oferty z zapytania ofertowego (AI).
 *  krok 1 (gdy jest plik): { action: 'prepare', company_id, file_name, size } → { path, token } (wysyłka prosto do magazynu)
 *  krok 2: { action: 'read', company_id, text?, path?, file_name?, mime_type? } → { id, number, matched, to_price, … }
 * Powstaje tylko szkic; do klienta nic nie wychodzi.
 */
export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const companyId = typeof body.company_id === 'string' ? body.company_id : null
  const g = await guardCompany(companyId, 'invoices', undefined, 'offers')
  if (g.error) return g.error
  const supabase = createServiceRoleClient()
  const prefix = `${companyId}/inquiry-uploads/`

  if (body.action === 'prepare') {
    const size = Number(body.size ?? 0)
    if (size > MAX_BYTES) return NextResponse.json({ error: 'Plik może mieć najwyżej 20 MB' }, { status: 400 })
    const path = prefix + crypto.randomUUID().slice(0, 8) + '-' + safeName(String(body.file_name ?? 'zapytanie'))
    const { data, error } = await supabase.storage.from(BUCKET).createSignedUploadUrl(path)
    if (error || !data) return dbError(error?.message ?? 'Nie udało się przygotować wysyłki')
    return NextResponse.json({ path: data.path, token: data.token })
  }

  if (body.action === 'read') {
    const text = typeof body.text === 'string' ? body.text : ''
    const path = typeof body.path === 'string' && body.path ? body.path : null
    let file: { bytes: Uint8Array; mime: string; name: string } | null = null
    if (path) {
      if (!path.startsWith(prefix) || path.includes('..')) return NextResponse.json({ error: 'Nieprawidłowa ścieżka pliku' }, { status: 400 })
      const name = String(body.file_name ?? 'zapytanie').slice(0, 200)
      const mime = inquiryMime(String(body.mime_type ?? ''), name)
      if (!mime) {
        await supabase.storage.from(BUCKET).remove([path]).catch(() => undefined)
        return NextResponse.json({ error: 'Załącznik dodaj jako PDF, zdjęcie, Word (.docx), Excel (.xlsx) albo plik tekstowy' }, { status: 400 })
      }
      const { data: blob, error: dlErr } = await supabase.storage.from(BUCKET).download(path)
      if (dlErr || !blob) return dbError(dlErr?.message ?? 'Nie znaleziono pliku')
      file = { bytes: new Uint8Array(await blob.arrayBuffer()), mime, name }
      await supabase.storage.from(BUCKET).remove([path]).catch(() => undefined)
    }
    if (!text.trim() && !file) return NextResponse.json({ error: 'Wklej treść zapytania albo dodaj załącznik' }, { status: 400 })

    const [{ data: company }, catalog, synonyms, costing] = await Promise.all([
      supabase.from('companies').select('name, nip').eq('id', companyId!).maybeSingle(),
      loadCatalog(companyId!),
      loadSynonyms(companyId!),
      loadCostingSettings(companyId!),
    ])
    const reading = await readInquiry({
      text,
      file,
      company: { name: company?.name ?? '', nip: company?.nip ?? null },
      companyId: companyId!,
      catalog,
      synonyms,
      costing,
    })
    if ('error' in reading) return NextResponse.json({ error: reading.error }, { status: 422 })
    if (!reading.items.length) {
      return NextResponse.json({ error: 'Nie znalazłem w zapytaniu prac do wyceny. Sprawdź treść albo załącznik.' }, { status: 422 })
    }
    const draft = await createOfferFromInquiry({ companyId: companyId!, userId: g.user.id, reading })
    if ('error' in draft) return NextResponse.json({ error: draft.error }, { status: 400 })
    return NextResponse.json(draft)
  }

  return NextResponse.json({ error: 'Nieznana operacja' }, { status: 400 })
}

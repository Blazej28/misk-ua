import crypto from 'crypto'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { guardCompany, dbError } from '@/lib/invoicing/api-guard'
import { loadTarget, parseRef, refColumn } from '@/lib/invoicing/payments'

export const dynamic = 'force-dynamic'

const ATTACHMENTS_BUCKET = 'invoice-attachments'
const MAX_BYTES = 20 * 1024 * 1024

function safeName(name: string) {
  const base = name.normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^\w.-]+/g, '_')
  return base.slice(-120) || 'plik'
}

/** GET /api/invoicing/attachments?source&id — załączniki faktury sprzedaży. */
export async function GET(request: NextRequest) {
  const sp = request.nextUrl.searchParams
  const ref = parseRef(sp.get('source'), sp.get('id'))
  if (!ref || ref.source === 'archive') return NextResponse.json({ error: 'Brak faktury' }, { status: 400 })
  const t = await loadTarget(ref)
  if (!t) return NextResponse.json({ error: 'Nie znaleziono faktury sprzedaży' }, { status: 404 })
  const g = await guardCompany(t.company_id)
  if (g.error) return g.error
  const supabase = createServiceRoleClient()
  const { data, error } = await supabase
    .from('sales_invoice_attachments')
    .select('id, kind, file_name, mime_type, size_bytes, created_at')
    .eq(refColumn(ref.source), ref.id)
    .order('created_at')
  if (error) return dbError(error.message)
  return NextResponse.json({ attachments: data ?? [] })
}

/**
 * POST /api/invoicing/attachments
 *  krok 1: { action: 'prepare', source, id, file_name, size } → { path, token } (podpisany adres wysyłki do Supabase Storage)
 *  krok 2: { action: 'confirm', source, id, kind, file_name, path, mime_type, size } → zapis w bazie
 * Plik idzie z przeglądarki prosto do magazynu, więc nie obowiązuje limit 4,5 MB funkcji Vercel.
 */
export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const ref = parseRef(body.source, body.id)
  if (!ref || ref.source === 'archive') return NextResponse.json({ error: 'Brak faktury' }, { status: 400 })
  const t = await loadTarget(ref)
  if (!t) return NextResponse.json({ error: 'Nie znaleziono faktury sprzedaży' }, { status: 404 })
  const g = await guardCompany(t.company_id, 'invoices')
  if (g.error) return g.error
  const supabase = createServiceRoleClient()
  const prefix = `${t.company_id}/${ref.source}/${ref.id}/`
  const size = Number(body.size ?? 0)
  if (size > MAX_BYTES) return NextResponse.json({ error: 'Plik może mieć najwyżej 20 MB' }, { status: 400 })

  if (body.action === 'prepare') {
    const path = prefix + crypto.randomUUID().slice(0, 8) + '/' + safeName(String(body.file_name ?? 'plik'))
    const { data, error } = await supabase.storage.from(ATTACHMENTS_BUCKET).createSignedUploadUrl(path)
    if (error || !data) return dbError(error?.message ?? 'Nie udało się przygotować wysyłki')
    return NextResponse.json({ path: data.path, token: data.token })
  }

  if (body.action === 'confirm') {
    const path = String(body.path ?? '')
    if (!path.startsWith(prefix) || path.includes('..')) return NextResponse.json({ error: 'Nieprawidłowa ścieżka pliku' }, { status: 400 })
    const { data, error } = await supabase
      .from('sales_invoice_attachments')
      .insert({
        company_id: t.company_id,
        [refColumn(ref.source)]: ref.id,
        kind: body.kind === 'other' ? 'other' : 'work_protocol',
        file_name: String(body.file_name ?? 'plik').slice(0, 200),
        storage_path: path,
        mime_type: typeof body.mime_type === 'string' ? body.mime_type.slice(0, 100) : null,
        size_bytes: Number.isFinite(size) && size > 0 ? size : null,
        uploaded_by: g.user.id,
      })
      .select('id, kind, file_name, mime_type, size_bytes, created_at')
      .single()
    if (error) return dbError(error.message)
    return NextResponse.json({ attachment: data })
  }

  return NextResponse.json({ error: 'Nieznana akcja' }, { status: 400 })
}

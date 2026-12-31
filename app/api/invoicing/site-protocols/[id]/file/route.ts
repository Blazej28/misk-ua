import { apiError } from '@/lib/http/api-errors'
import crypto from 'crypto'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import {
  requireCompanyProtocol,
  safeFileName,
  SIGNED_BUCKET,
  SIGNED_FILE_TYPES,
  SIGNED_MAX_BYTES,
  signedFileUrl,
} from '@/lib/invoicing/site-protocols-server'
import { safeErrorStatus, safeErrorText } from '@/lib/security/safe-error'

export const dynamic = 'force-dynamic'

/** GET /api/invoicing/site-protocols/[id]/file[?download=1] — podpisany skan protokołu (podgląd w firmie). */
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const a = await requireCompanyProtocol(id)
  if ('error' in a) return a.error
  if (!a.protocol.signed_file || a.protocol.status === 'draft') return apiError(404, 'file_missing')
  const url = await signedFileUrl(a.protocol.signed_file, request.nextUrl.searchParams.get('download') === '1')
  if (!url) return apiError(500, 'file_open_failed')
  return NextResponse.redirect(url)
}

/**
 * POST — firma wgrywa protokół podpisany przez siebie (pieczątka, podpis). Od tej chwili to on jest oryginałem:
 * firma i protokolant widzą tylko ten plik.
 *  { action: 'prepare', file_name, size } → { path, token };  { action: 'confirm', path, file_name, mime_type, size }
 */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const a = await requireCompanyProtocol(id, true)
  if ('error' in a) return a.error
  const p = a.protocol
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const supabase = createServiceRoleClient()
  const prefix = `${p.company_id}/site-protocols/${p.id}/`
  if (body.action === 'prepare') {
    if (Number(body.size ?? 0) > SIGNED_MAX_BYTES) return apiError(400, 'file_max_20mb')
    const path = prefix + crypto.randomUUID().slice(0, 8) + '/' + safeFileName(String(body.file_name ?? 'protokol'))
    const { data, error } = await supabase.storage.from(SIGNED_BUCKET).createSignedUploadUrl(path)
    if (error || !data)
      return NextResponse.json(
        { error: safeErrorText(error?.message) ?? 'Nie udało się przygotować wysyłki' },
        { status: 500 },
      )
    return NextResponse.json({ path: data.path, token: data.token })
  }
  if (body.action === 'confirm') {
    const path = String(body.path ?? '')
    if (!path.startsWith(prefix) || path.includes('..')) return apiError(400, 'file_path_invalid')
    const mime = String(body.mime_type ?? '')
      .toLowerCase()
      .replace('image/jpg', 'image/jpeg')
    if (!SIGNED_FILE_TYPES.includes(mime)) {
      await supabase.storage
        .from(SIGNED_BUCKET)
        .remove([path])
        .catch(() => undefined)
      return NextResponse.json({ error: 'Dodaj protokół jako PDF albo zdjęcie (JPG, PNG)' }, { status: 400 })
    }
    const file = {
      path,
      name: String(body.file_name ?? 'protokol').slice(0, 200),
      mime,
      size: Math.max(0, Number(body.size ?? 0)),
      signed_by_company: true,
    }
    const { error } = await supabase
      .from('site_protocols')
      .update({ signed_file: file, updated_at: new Date().toISOString() })
      .eq('id', id)
    if (error)
      return NextResponse.json({ error: safeErrorText(error?.message) }, { status: safeErrorStatus(error?.message) })
    // Stary plik usuwamy tylko, gdy był w katalogu protokołów (skan z faktury albo z „Moje dokumenty” zostaje tam, gdzie był)
    const old = p.signed_file?.path
    if (old && old !== path && old.startsWith(`${p.company_id}/site-protocols/`) && !old.includes('/from-documents/'))
      await supabase.storage
        .from(SIGNED_BUCKET)
        .remove([old])
        .catch(() => undefined)
    return NextResponse.json({ ok: true })
  }
  return apiError(400, 'unknown_operation')
}

/** DELETE — odpięcie skanu od protokołu (plik z katalogu protokołów jest usuwany, skan z faktury / dokumentów zostaje). */
export async function DELETE(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const a = await requireCompanyProtocol(id, true)
  if ('error' in a) return a.error
  const p = a.protocol
  if (!p.signed_file) return NextResponse.json({ ok: true })
  const supabase = createServiceRoleClient()
  await supabase.from('site_protocols').update({ signed_file: null, updated_at: new Date().toISOString() }).eq('id', id)
  const old = p.signed_file.path
  if (old.startsWith(`${p.company_id}/site-protocols/`) && !old.includes('/from-documents/'))
    await supabase.storage
      .from(SIGNED_BUCKET)
      .remove([old])
      .catch(() => undefined)
  return NextResponse.json({ ok: true })
}

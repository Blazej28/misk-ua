import crypto from 'crypto'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import {
  requireOwnProtocol,
  safeFileName,
  SIGNED_BUCKET,
  SIGNED_FILE_TYPES,
  SIGNED_MAX_BYTES,
  signedFileUrl,
} from '@/lib/invoicing/site-protocols-server'
import { writerCanEdit } from '@/lib/invoicing/site-protocols'
import { safeErrorText } from '@/lib/security/safe-error'

export const dynamic = 'force-dynamic'

/** GET /api/protokolant/protocols/[id]/file[?download=1] — podpisany skan własnego protokołu. */
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const a = await requireOwnProtocol(id)
  if ('error' in a) return a.error
  if (!a.protocol.signed_file) return NextResponse.json({ error: 'Brak pliku' }, { status: 404 })
  const url = await signedFileUrl(a.protocol.signed_file, request.nextUrl.searchParams.get('download') === '1')
  if (!url) return NextResponse.json({ error: 'Nie udało się otworzyć pliku' }, { status: 500 })
  return NextResponse.redirect(url)
}

/**
 * POST /api/protokolant/protocols/[id]/file — podpisany protokół (skan / zdjęcie / PDF):
 *  { action: 'prepare', file_name, size } → { path, token } (wysyłka prosto do magazynu)
 *  { action: 'confirm', path, file_name, mime_type, size } → zapis przy protokole (zastępuje poprzedni)
 */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const a = await requireOwnProtocol(id)
  if ('error' in a) return a.error
  const p = a.protocol
  if (!writerCanEdit(p.status)) return NextResponse.json({ error: 'Protokół jest już zatwierdzony, nie można go zmienić' }, { status: 409 })
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const supabase = createServiceRoleClient()
  const prefix = `${p.company_id}/site-protocols/${p.id}/`

  if (body.action === 'prepare') {
    if (Number(body.size ?? 0) > SIGNED_MAX_BYTES) return NextResponse.json({ error: 'Plik może mieć najwyżej 20 MB' }, { status: 400 })
    const path = prefix + crypto.randomUUID().slice(0, 8) + '/' + safeFileName(String(body.file_name ?? 'protokol'))
    const { data, error } = await supabase.storage.from(SIGNED_BUCKET).createSignedUploadUrl(path)
    if (error || !data) return NextResponse.json({ error: safeErrorText(error?.message) ?? 'Nie udało się przygotować wysyłki' }, { status: 500 })
    return NextResponse.json({ path: data.path, token: data.token })
  }

  if (body.action === 'confirm') {
    const path = String(body.path ?? '')
    if (!path.startsWith(prefix) || path.includes('..')) return NextResponse.json({ error: 'Nieprawidłowa ścieżka pliku' }, { status: 400 })
    const mime = String(body.mime_type ?? '').toLowerCase().replace('image/jpg', 'image/jpeg')
    if (!SIGNED_FILE_TYPES.includes(mime)) {
      await supabase.storage.from(SIGNED_BUCKET).remove([path]).catch(() => undefined)
      return NextResponse.json({ error: 'Dodaj protokół jako PDF albo zdjęcie (JPG, PNG)' }, { status: 400 })
    }
    const file = { path, name: String(body.file_name ?? 'protokol').slice(0, 200), mime, size: Math.max(0, Number(body.size ?? 0)) }
    const { error } = await supabase.from('site_protocols').update({ signed_file: file, updated_at: new Date().toISOString() }).eq('id', id)
    if (error) return NextResponse.json({ error: safeErrorText(error?.message) }, { status: 500 })
    if (p.signed_file && p.signed_file.path !== path) await supabase.storage.from(SIGNED_BUCKET).remove([p.signed_file.path]).catch(() => undefined)
    return NextResponse.json({ ok: true, file: { name: file.name, mime: file.mime, size: file.size } })
  }

  return NextResponse.json({ error: 'Nieznana operacja' }, { status: 400 })
}

/** DELETE — usunięcie podpisanego skanu. */
export async function DELETE(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const a = await requireOwnProtocol(id)
  if ('error' in a) return a.error
  if (!writerCanEdit(a.protocol.status)) return NextResponse.json({ error: 'Protokół jest już zatwierdzony, nie można go zmienić' }, { status: 409 })
  if (!a.protocol.signed_file) return NextResponse.json({ ok: true })
  const supabase = createServiceRoleClient()
  await supabase.from('site_protocols').update({ signed_file: null, updated_at: new Date().toISOString() }).eq('id', id)
  await supabase.storage.from(SIGNED_BUCKET).remove([a.protocol.signed_file.path]).catch(() => undefined)
  return NextResponse.json({ ok: true })
}

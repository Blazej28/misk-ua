import { apiError } from '@/lib/http/api-errors'
import crypto from 'crypto'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { guardCompany, dbError } from '@/lib/invoicing/api-guard'
import { readProtocol, PROTOCOL_FILE_TYPES } from '@/lib/invoicing/protocol-ai'
import { createProtocolDraft } from '@/lib/invoicing/protocol-draft'
import { safeErrorText } from '@/lib/security/safe-error'

export const dynamic = 'force-dynamic'
export const maxDuration = 120

const BUCKET = 'invoice-attachments'
const MAX_BYTES = 20 * 1024 * 1024

const safeName = (name: string) =>
  name
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^\w.-]+/g, '_')
    .slice(-100) || 'protokol'

/**
 * POST /api/invoicing/invoices/from-protocol — szkic faktury sprzedaży z protokołu odbioru (AI).
 *  krok 1: { action: 'prepare', company_id, file_name, size } → { path, token } (wysyłka pliku prosto do magazynu)
 *  krok 2: { action: 'read', company_id, path, file_name, mime_type } → { id, summary } (szkic, nie wystawiony)
 * Fakturę wystawia dopiero użytkownik przyciskiem „Wystaw” na szkicu.
 */
export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const companyId = typeof body.company_id === 'string' ? body.company_id : null
  const g = await guardCompany(companyId, 'invoices', undefined, undefined, true)
  if (g.error) return g.error
  const supabase = createServiceRoleClient()
  const prefix = `${companyId}/protocol-uploads/`

  if (body.action === 'prepare') {
    const size = Number(body.size ?? 0)
    if (size > MAX_BYTES) return apiError(400, 'file_max_20mb')
    const path = prefix + crypto.randomUUID().slice(0, 8) + '/' + safeName(String(body.file_name ?? 'protokol'))
    const { data, error } = await supabase.storage.from(BUCKET).createSignedUploadUrl(path)
    if (error || !data) return dbError(error?.message ?? 'Nie udało się przygotować wysyłki')
    return NextResponse.json({ path: data.path, token: data.token })
  }

  if (body.action === 'read') {
    const path = String(body.path ?? '')
    if (!path.startsWith(prefix) || path.includes('..')) return apiError(400, 'file_path_invalid')
    const mime = String(body.mime_type ?? '')
      .toLowerCase()
      .replace('image/jpg', 'image/jpeg')
    if (!PROTOCOL_FILE_TYPES.includes(mime))
      return NextResponse.json({ error: 'Protokół dodaj jako PDF albo zdjęcie (JPG, PNG)' }, { status: 400 })
    const { data: blob, error: dlErr } = await supabase.storage.from(BUCKET).download(path)
    if (dlErr || !blob) return dbError(dlErr?.message ?? 'Nie znaleziono pliku')
    const bytes = new Uint8Array(await blob.arrayBuffer())
    const remove = () =>
      supabase.storage
        .from(BUCKET)
        .remove([path])
        .catch(() => undefined)

    const { data: company } = await supabase.from('companies').select('name, nip').eq('id', companyId!).maybeSingle()
    const reading = await readProtocol({
      file: { bytes, mime },
      company: { name: company?.name ?? '', nip: company?.nip ?? null },
      companyId,
    })
    if ('error' in reading) {
      await remove()
      return NextResponse.json({ error: reading.error }, { status: 422 })
    }
    if (!reading.items.length) {
      await remove()
      return NextResponse.json({ error: 'Nie znalazłem w pliku prac ani kwot do zafakturowania' }, { status: 422 })
    }
    const draft = await createProtocolDraft({
      companyId: companyId!,
      userId: g.user.id,
      reading,
      file: { bytes, mime, name: String(body.file_name ?? 'protokol').slice(0, 200) },
    })
    await remove()
    if ('error' in draft) return NextResponse.json({ error: draft.error }, { status: 400 })
    return NextResponse.json({ id: draft.invoiceId, summary: draft.summary })
  }

  return apiError(400, 'unknown_operation')
}

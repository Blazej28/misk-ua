import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { jsonError } from '@/lib/auth/company-access'
import { checkFiles, cleanText, displayFileName, requireThreadMember, storeMessageFile } from '@/lib/messages/access'
import { filesFromForm } from '@/lib/messages/service'

export const dynamic = 'force-dynamic'

/**
 * POST /api/messages/attachments/{id}/sign (multipart): action=sign|reject, note, file (opcjonalnie podpisany plik)
 *
 * Potwierdzenie (akceptacja) dokumentu przez uczestnika rozmowy. To NIE jest kwalifikowany podpis elektroniczny:
 * zapisujemy kto, kiedy i z jakiego adresu IP zaakceptował. Dokument podpisany np. Profilem Zaufanym
 * albo podpisem kwalifikowanym można dołączyć jako plik.
 */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  if (!/^[0-9a-f-]{36}$/.test(id)) return apiError(404, 'file_not_found')
  const supabase = createServiceRoleClient()
  const { data: att } = await supabase
    .from('message_attachments')
    .select('id, thread_id, company_id, uploaded_by, needs_signature')
    .eq('id', id)
    .maybeSingle()
  if (!att) return apiError(404, 'file_not_found')

  // firma i uczestnictwo sprawdzane na podstawie rozmowy z bazy, nie danych z żądania
  const g = await requireThreadMember(att.thread_id)
  if (g.error) return g.error
  const me = g.access.user.id
  if (!att.needs_signature) return jsonError(400, 'Ten plik nie wymaga podpisu')
  if (att.uploaded_by === me) return jsonError(400, 'Nie można podpisać własnego pliku')

  const fd = await request.formData().catch(() => null)
  if (!fd) return apiError(400, 'invalid_form')
  const action = fd.get('action')
  if (action !== 'sign' && action !== 'reject') return apiError(400, 'unknown_operation')
  const note = cleanText(fd.get('note'), 1000) || null
  const files = filesFromForm(fd, 'file').slice(0, 1)
  const fileErr = checkFiles(files)
  if (fileErr) return jsonError(400, fileErr)

  const { data: existing } = await supabase
    .from('message_signatures')
    .select('id')
    .eq('attachment_id', id)
    .eq('user_id', me)
    .maybeSingle()
  if (existing) return jsonError(409, 'Ten dokument ma już Twoją odpowiedź')

  let signed: { pathname: string; name: string } | null = null
  if (files[0] && action === 'sign') {
    try {
      const s = await storeMessageFile(att.company_id, att.thread_id, files[0])
      signed = { pathname: s.pathname, name: displayFileName(files[0].name) }
    } catch (e) {
      console.error('[messages] signed file upload error:', (e as Error).message)
      return jsonError(500, 'Nie udało się przesłać pliku')
    }
  }

  const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || null
  const { error } = await supabase.from('message_signatures').insert({
    attachment_id: id,
    thread_id: att.thread_id,
    user_id: me,
    status: action === 'sign' ? 'signed' : 'rejected',
    note,
    signed_file_name: signed?.name ?? null,
    signed_file_path: signed?.pathname ?? null,
    ip_address: ip,
  })
  if (error) {
    if (error.code === '23505') return jsonError(409, 'Ten dokument ma już Twoją odpowiedź')
    return jsonError(500, 'Nie udało się zapisać podpisu')
  }
  await supabase.from('message_threads').update({ last_message_at: new Date().toISOString() }).eq('id', att.thread_id)
  return NextResponse.json({ success: true })
}

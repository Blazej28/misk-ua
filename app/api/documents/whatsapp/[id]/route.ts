import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { jsonError, requireRowCompanyAccess } from '@/lib/auth/company-access'
import { ownWhatsAppPhones } from '@/lib/whatsapp/visibility'

export const dynamic = 'force-dynamic'

/**
 * DELETE /api/documents/whatsapp/:id — Moje dokumenty → ⋯ → „Usuń” przy pliku z WhatsAppa,
 * którego nie zapisano jako dokument (np. błędnie wysłane zdjęcie). Usuwa wiadomość z plikiem.
 * Plik zapisany jako dokument usuwa się zwykłym DELETE /api/documents/:id.
 */
export async function DELETE(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const g = await requireRowCompanyAccess('whatsapp_messages', id, { permission: 'documents', write: true })
  if (g.error) return g.error
  const supabase = createServiceRoleClient()
  const { data: msg } = await supabase
    .from('whatsapp_messages')
    .select('id, direction, user_phone, document_id')
    .eq('id', id)
    .maybeSingle()
  if (!msg || msg.direction !== 'incoming') return jsonError(404, 'Не знайдено')
  if (msg.document_id) {
    const { data: doc } = await supabase.from('documents').select('id').eq('id', msg.document_id).maybeSingle()
    if (doc)
      return jsonError(409, 'Цей файл уже збережено як документ – видаліть його в «Мої документи» → ⋯ → «Видалити»')
  }
  // Tylko pliki z własnego numeru (cudze rozmowy są prywatne) – chyba że superadmin
  if (!g.access.isSuperAdmin) {
    const phones = await ownWhatsAppPhones(g.access.user.id)
    if (!msg.user_phone || !phones.includes(String(msg.user_phone)))
      return jsonError(403, 'Можна видаляти лише файли, надіслані з вашого номера')
  }
  const { error } = await supabase.from('whatsapp_messages').delete().eq('id', id)
  if (error) return jsonError(500, 'Не вдалося видалити файл')
  return NextResponse.json({ success: true })
}

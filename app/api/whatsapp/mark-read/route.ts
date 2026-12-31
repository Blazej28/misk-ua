import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireRowCompanyAccess } from '@/lib/auth/company-access'
import { metaMarkRead } from '@/lib/whatsapp/meta'

// Oznacza wiadomość WhatsApp jako przeczytaną (niebieskie ptaszki u nadawcy)
export async function POST(request: NextRequest) {
  const __b = await request
    .clone()
    .json()
    .catch(() => ({}))
  const __g = await requireRowCompanyAccess('whatsapp_messages', __b?.messageId, { module: 'whatsapp', write: true })
  if (__g.error) return __g.error
  try {
    const { messageId } = await request.json()
    // Identyfikator wiadomości u Meta bierzemy z rekordu tej firmy, nie z przeglądarki (przegląd 15.12, F-10)
    const supabase = createServiceRoleClient()
    const { data: msg } = await supabase
      .from('whatsapp_messages')
      .select('id, message_sid')
      .eq('id', String(messageId ?? ''))
      .eq('company_id', __g.companyId!)
      .maybeSingle()
    if (!msg?.message_sid) return NextResponse.json({ error: 'Nie znaleziono wiadomości' }, { status: 404 })

    // Meta: oznaczenie jako przeczytane (niebieskie ptaszki u nadawcy)
    if (!(await metaMarkRead(String(msg.message_sid)))) {
      return NextResponse.json({ error: 'Failed to mark as read' }, { status: 502 })
    }
    await supabase.from('whatsapp_messages').update({ status: 'read' }).eq('id', msg.id)

    return NextResponse.json({ success: true })
  } catch (error) {
    console.error('Mark as read error:', error)
    return apiError(500, 'server')
  }
}

import { noteSuperAdminReads } from '@/lib/auth/superadmin-audit'
import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { metaFromNumber } from '@/lib/whatsapp/meta'
import { deliverWhatsApp } from '@/lib/whatsapp/send'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { canAccessCompany, requireStaff, requireUser } from '@/lib/auth/company-access'
import { canReadConversations } from '@/lib/ai-center/access'
import type { SessionUser } from '@/lib/session'
import { isHiddenTopic } from '@/lib/si-msk/accountant-core'
import { safeErrorStatus, safeErrorText } from '@/lib/security/safe-error'

// Helper: Check if user can access conversation's company
async function canUserAccessConversation(
  supabase: ReturnType<typeof createServiceRoleClient>,
  user: SessionUser,
  conversationId: string,
  write = false,
): Promise<boolean> {
  // Super admin can access everything
  if (user.role === 'super_admin') {
    return true
  }

  // Get conversation's company_id
  const { data: conv } = await supabase.from('conversations').select('company_id').eq('id', conversationId).single()

  if (!conv || !conv.company_id) {
    return false
  }

  // Check if user has access to this company
  const { data: access } = await supabase
    .from('company_users')
    .select('id')
    .eq('user_id', user.id)
    .eq('company_id', conv.company_id)
    .in('role', ['accountant', 'accountant_admin']) // tylko księgowa firmy (F-2, przegląd 15.12)
    .limit(1)

  if (!access?.length) return false
  // Sama rola nie wystarczy: usunięta firma, a przy wysyłce także zawieszone biuro
  return (
    (await canAccessCompany(user, conv.company_id as string, { write })) &&
    (await canReadConversations(user, conv.company_id as string))
  )
}

// POST /api/ai-center/messages - wyślij wiadomość WhatsApp
export async function POST(request: NextRequest) {
  const __u = await requireStaff()
  if (__u.error) return __u.error
  try {
    const supabase = createServiceRoleClient()

    const body = await request.json()
    const { conversation_id, to_number, body: messageBody, template_id } = body
    const user_id = __u.user.id
    const user_role = __u.user.role

    // SECURITY: przy rozmowie numer odbiorcy bierzemy z rozmowy w bazie, nie z żądania – inaczej osoba z dostępem
    // do jednej rozmowy mogłaby wysłać wiadomość z numeru aplikacji na dowolny numer (H-05)
    let recipient: string | null = typeof to_number === 'string' ? to_number : null
    if (conversation_id) {
      const { data: convPhone } = await supabase
        .from('conversations')
        .select('contact_phone')
        .eq('id', conversation_id)
        .maybeSingle()
      recipient = (convPhone?.contact_phone as string | null) ?? null
    }

    if (!recipient) {
      return NextResponse.json(
        {
          success: false,
          error: 'to_number is required',
        },
        { status: 400 },
      )
    }

    if (!messageBody && !template_id) {
      return NextResponse.json(
        {
          success: false,
          error: 'body or template_id is required',
        },
        { status: 400 },
      )
    }

    // SECURITY: bez rozmowy (dowolny numer) wysyła tylko superadmin – konto biura może się założyć samo,
    // więc nie może pisać z numeru aplikacji do obcych osób
    if (!conversation_id && user_role !== 'super_admin') {
      return NextResponse.json({ success: false, error: 'conversation_id is required' }, { status: 400 })
    }

    // SECURITY: Check access if conversation_id provided
    if (conversation_id && user_id) {
      const canAccess = await canUserAccessConversation(supabase, __u.user, conversation_id, true)
      if (!canAccess) {
        return NextResponse.json(
          {
            success: false,
            error: 'Access denied to this conversation',
          },
          { status: 403 },
        )
      }
    }

    // Pobierz treść z szablonu jeśli podano
    let finalBody = messageBody
    if (template_id && !messageBody) {
      // Szablon aktywny; poza superadminem tylko wspólny albo własny – nie cudzy po UUID (przegląd 15.12, F-13)
      let tq = supabase.from('message_templates').select('body').eq('id', String(template_id)).eq('is_active', true)
      if (user_role !== 'super_admin') tq = tq.or(`created_by_user_id.is.null,created_by_user_id.eq.${user_id}`)
      const { data: template } = await tq.maybeSingle()

      if (template) {
        finalBody = template.body
      }
    }

    // Formatuj numer telefonu
    const formattedNumber = recipient.startsWith('whatsapp:') ? recipient : `whatsapp:${recipient}`

    const fromNumber = metaFromNumber()

    // Firma rozmowy – wiadomość od księgowej zostaje w tej samej rozmowie (numer + firma)
    const { data: convRow } = conversation_id
      ? await supabase.from('conversations').select('company_id').eq('id', conversation_id).maybeSingle()
      : { data: null }

    // Wyślij przez wspólną wysyłkę WhatsApp (blokada demo, F-20)
    const sent = await deliverWhatsApp(formattedNumber, { text: finalBody }, { companyId: convRow?.company_id ?? null })
    if (!sent.ok) {
      console.error('[ai-center/messages] błąd Meta:', sent.error)
      return NextResponse.json({ success: false, error: `WhatsApp: ${sent.error}` }, { status: 500 })
    }
    const waMessage = { sid: sent.id, accountSid: process.env.META_WA_PHONE_NUMBER_ID ?? null, status: 'sent' }

    // Zapisz wiadomość do bazy danych
    const { data: savedMessage, error: dbError } = await supabase
      .from('whatsapp_messages')
      .insert({
        message_sid: waMessage.sid,
        account_sid: waMessage.accountSid,
        from_number: fromNumber,
        to_number: formattedNumber,
        body: finalBody,
        direction: 'outgoing',
        status: waMessage.status || 'sent',
        conversation_id: conversation_id,
        company_id: convRow?.company_id ?? null,
        user_phone: formattedNumber.replace('whatsapp:', ''),
        num_media: 0,
      })
      .select()
      .single()

    if (dbError) {
      console.error('Error saving message to DB:', dbError)
      // Wiadomość została wysłana, więc zwracamy sukces mimo błędu DB
    }

    // Aktualizuj konwersację
    if (conversation_id) {
      await supabase
        .from('conversations')
        .update({
          last_message_at: new Date().toISOString(),
          last_message_preview: finalBody.substring(0, 100),
          updated_at: new Date().toISOString(),
        })
        .eq('id', conversation_id)
    }

    return NextResponse.json({
      success: true,
      message: savedMessage || {
        id: waMessage.sid,
        message_sid: waMessage.sid,
        from_number: fromNumber,
        to_number: formattedNumber,
        body: finalBody,
        direction: 'outgoing',
        status: waMessage.status,
        created_at: new Date().toISOString(),
        num_media: 0,
      },
      message_sid: waMessage.sid,
    })
  } catch (error) {
    console.error('Error sending message:', error)
    return apiError(500, 'server')
  }
}

// GET /api/ai-center/messages - pobierz wiadomości dla konwersacji
export async function GET(request: NextRequest) {
  const __u = await requireUser()
  if (__u.error) return __u.error
  try {
    const supabase = createServiceRoleClient()
    const { searchParams } = new URL(request.url)
    const conversationId = searchParams.get('conversation_id')
    const userId = __u.user.id
    const userRole = __u.user.role
    const limit = parseInt(searchParams.get('limit') || '100')
    const offset = parseInt(searchParams.get('offset') || '0')

    if (!conversationId) {
      return NextResponse.json(
        {
          success: false,
          error: 'conversation_id is required',
        },
        { status: 400 },
      )
    }

    // SECURITY: Check access
    if (userId) {
      const canAccess = await canUserAccessConversation(supabase, __u.user, conversationId)
      if (!canAccess) {
        return NextResponse.json(
          {
            success: false,
            error: 'Access denied to this conversation',
          },
          { status: 403 },
        )
      }
    }

    // Pobierz konwersację żeby uzyskać numer telefonu
    const { data: conversation } = await supabase
      .from('conversations')
      .select('contact_phone, company_id')
      .eq('id', conversationId)
      .single()

    if (!conversation) {
      return NextResponse.json(
        {
          success: false,
          error: 'Conversation not found',
        },
        { status: 404 },
      )
    }

    await noteSuperAdminReads(__u.user, [conversation.company_id], 'whatsapp')
    // Wiadomości tej rozmowy (jedna rozmowa = numer + firma)
    const { data: rawMessages, error } = await supabase
      .from('whatsapp_messages')
      .select('*')
      .eq('conversation_id', conversationId)
      .order('created_at', { ascending: true })
      .order('id')
      .range(offset, offset + limit - 1)
    // Księgowa nie widzi pytań o obsługę programu, pogaduszek i treści nieprzyzwoitych
    const messages = userRole === 'super_admin' ? rawMessages : (rawMessages ?? []).filter(m => !isHiddenTopic(m.topic))

    if (error) {
      return NextResponse.json(
        { success: false, error: safeErrorText(error?.message) },
        { status: safeErrorStatus(error?.message) },
      )
    }

    return NextResponse.json({
      success: true,
      messages: messages || [],
    })
  } catch (error) {
    console.error('Error fetching messages:', error)
    return apiError(500, 'server')
  }
}

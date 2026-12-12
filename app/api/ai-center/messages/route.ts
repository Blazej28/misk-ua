import { NextRequest, NextResponse } from 'next/server'
import { metaFromNumber, metaSendText } from '@/lib/whatsapp/meta'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireStaff, requireUser } from '@/lib/auth/company-access'
import { isHiddenTopic } from '@/lib/si-msk/accountant-core'
import { safeErrorText } from '@/lib/security/safe-error'


// Helper: Check if user can access conversation's company
async function canUserAccessConversation(
  supabase: ReturnType<typeof createServiceRoleClient>,
  userId: string,
  userRole: string,
  conversationId: string
): Promise<boolean> {
  // Super admin can access everything
  if (userRole === 'super_admin') {
    return true
  }
  
  // Get conversation's company_id
  const { data: conv } = await supabase
    .from('conversations')
    .select('company_id')
    .eq('id', conversationId)
    .single()
  
  if (!conv || !conv.company_id) {
    return false
  }
  
  // Check if user has access to this company
  const { data: access } = await supabase
    .from('company_users')
    .select('id')
    .eq('user_id', userId)
    .eq('company_id', conv.company_id)
    .limit(1)
  
  return (access && access.length > 0) || false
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

    if (!to_number) {
      return NextResponse.json({ 
        success: false, 
        error: 'to_number is required' 
      }, { status: 400 })
    }

    if (!messageBody && !template_id) {
      return NextResponse.json({ 
        success: false, 
        error: 'body or template_id is required' 
      }, { status: 400 })
    }

    // SECURITY: bez rozmowy (dowolny numer) wysyła tylko superadmin – konto biura może się założyć samo,
    // więc nie może pisać z numeru aplikacji do obcych osób
    if (!conversation_id && user_role !== 'super_admin') {
      return NextResponse.json({ success: false, error: 'conversation_id is required' }, { status: 400 })
    }

    // SECURITY: Check access if conversation_id provided
    if (conversation_id && user_id) {
      const canAccess = await canUserAccessConversation(supabase, user_id, user_role || '', conversation_id)
      if (!canAccess) {
        return NextResponse.json({ 
          success: false, 
          error: 'Access denied to this conversation' 
        }, { status: 403 })
      }
    }

    // Pobierz treść z szablonu jeśli podano
    let finalBody = messageBody
    if (template_id && !messageBody) {
      const { data: template } = await supabase
        .from('message_templates')
        .select('body')
        .eq('id', template_id)
        .single()
      
      if (template) {
        finalBody = template.body
      }
    }

    // Formatuj numer telefonu
    const formattedNumber = to_number.startsWith('whatsapp:') 
      ? to_number 
      : `whatsapp:${to_number}`

    const fromNumber = metaFromNumber()

    // Wyślij przez Meta Cloud API
    const sent = await metaSendText(formattedNumber, finalBody)
    if (!sent.ok) {
      console.error('[ai-center/messages] błąd Meta:', sent.error)
      return NextResponse.json({ success: false, error: `WhatsApp: ${sent.error}` }, { status: 500 })
    }
    const waMessage = { sid: sent.id, accountSid: process.env.META_WA_PHONE_NUMBER_ID ?? null, status: 'sent' }

    // Firma rozmowy – wiadomość od księgowej zostaje w tej samej rozmowie (numer + firma)
    const { data: convRow } = conversation_id
      ? await supabase.from('conversations').select('company_id').eq('id', conversation_id).maybeSingle()
      : { data: null }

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
      console.error('[v0] Error saving message to DB:', dbError)
      // Wiadomość została wysłana, więc zwracamy sukces mimo błędu DB
    }

    // Aktualizuj konwersację
    if (conversation_id) {
      await supabase
        .from('conversations')
        .update({
          last_message_at: new Date().toISOString(),
          last_message_preview: finalBody.substring(0, 100),
          updated_at: new Date().toISOString()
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
        num_media: 0
      },
      message_sid: waMessage.sid
    })
  } catch (error) {
    console.error('[v0] Error sending message:', error)
    return NextResponse.json({ 
      success: false, 
      error: 'Internal server error' 
    }, { status: 500 })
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
      return NextResponse.json({ 
        success: false, 
        error: 'conversation_id is required' 
      }, { status: 400 })
    }

    // SECURITY: Check access
    if (userId) {
      const canAccess = await canUserAccessConversation(supabase, userId, userRole, conversationId)
      if (!canAccess) {
        return NextResponse.json({ 
          success: false, 
          error: 'Access denied to this conversation' 
        }, { status: 403 })
      }
    }

    // Pobierz konwersację żeby uzyskać numer telefonu
    const { data: conversation } = await supabase
      .from('conversations')
      .select('contact_phone, company_id')
      .eq('id', conversationId)
      .single()

    if (!conversation) {
      return NextResponse.json({ 
        success: false, 
        error: 'Conversation not found' 
      }, { status: 404 })
    }

    // Wiadomości tej rozmowy (jedna rozmowa = numer + firma)
    const { data: rawMessages, error } = await supabase
      .from('whatsapp_messages')
      .select('*')
      .eq('conversation_id', conversationId)
      .order('created_at', { ascending: true })
      .range(offset, offset + limit - 1)
    // Księgowa nie widzi pytań o obsługę programu, pogaduszek i treści nieprzyzwoitych
    const messages = userRole === 'super_admin' ? rawMessages : (rawMessages ?? []).filter(m => !isHiddenTopic(m.topic))

    if (error) {
      return NextResponse.json({ success: false, error: safeErrorText(error?.message) }, { status: 500 })
    }

    return NextResponse.json({
      success: true,
      messages: messages || []
    })
  } catch (error) {
    console.error('[v0] Error fetching messages:', error)
    return NextResponse.json({ 
      success: false, 
      error: 'Internal server error' 
    }, { status: 500 })
  }
}

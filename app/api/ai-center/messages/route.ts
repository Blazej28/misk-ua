import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import twilio from 'twilio'

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!
)

// Twilio client
const twilioClient = twilio(
  process.env.TWILIO_ACCOUNT_SID,
  process.env.TWILIO_AUTH_TOKEN
)

// POST /api/ai-center/messages - wyślij wiadomość WhatsApp
export async function POST(request: NextRequest) {
  try {
    const body = await request.json()
    const { conversation_id, to_number, body: messageBody, template_id } = body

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

    const fromNumber = process.env.TWILIO_WHATSAPP_FROM || 'whatsapp:+14155238886'

    // Wyślij przez Twilio
    let twilioMessage
    try {
      twilioMessage = await twilioClient.messages.create({
        body: finalBody,
        from: fromNumber,
        to: formattedNumber
      })
      
      console.log('[v0] WhatsApp message sent:', twilioMessage.sid)
    } catch (twilioError: any) {
      console.error('[v0] Twilio error:', twilioError)
      return NextResponse.json({ 
        success: false, 
        error: `Twilio error: ${twilioError.message}` 
      }, { status: 500 })
    }

    // Zapisz wiadomość do bazy danych
    const { data: savedMessage, error: dbError } = await supabase
      .from('whatsapp_messages')
      .insert({
        message_sid: twilioMessage.sid,
        account_sid: twilioMessage.accountSid,
        from_number: fromNumber,
        to_number: formattedNumber,
        body: finalBody,
        direction: 'outgoing',
        status: twilioMessage.status || 'sent',
        conversation_id: conversation_id,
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
        id: twilioMessage.sid,
        message_sid: twilioMessage.sid,
        from_number: fromNumber,
        to_number: formattedNumber,
        body: finalBody,
        direction: 'outgoing',
        status: twilioMessage.status,
        created_at: new Date().toISOString(),
        num_media: 0
      },
      twilio_sid: twilioMessage.sid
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
  try {
    const { searchParams } = new URL(request.url)
    const conversationId = searchParams.get('conversation_id')
    const limit = parseInt(searchParams.get('limit') || '100')
    const offset = parseInt(searchParams.get('offset') || '0')

    if (!conversationId) {
      return NextResponse.json({ 
        success: false, 
        error: 'conversation_id is required' 
      }, { status: 400 })
    }

    // Pobierz konwersację żeby uzyskać numer telefonu
    const { data: conversation } = await supabase
      .from('conversations')
      .select('contact_phone')
      .eq('id', conversationId)
      .single()

    if (!conversation) {
      return NextResponse.json({ 
        success: false, 
        error: 'Conversation not found' 
      }, { status: 404 })
    }

    // Pobierz wiadomości
    const { data: messages, error } = await supabase
      .from('whatsapp_messages')
      .select('*')
      .or(`conversation_id.eq.${conversationId},from_number.eq.${conversation.contact_phone},to_number.eq.${conversation.contact_phone}`)
      .order('created_at', { ascending: true })
      .range(offset, offset + limit - 1)

    if (error) {
      return NextResponse.json({ success: false, error: error.message }, { status: 500 })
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

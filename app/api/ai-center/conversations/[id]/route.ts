import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!
)

// GET /api/ai-center/conversations/[id] - szczegóły konwersacji z wiadomościami
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params

    // Pobierz konwersację
    const { data: conversation, error: convError } = await supabase
      .from('conversations')
      .select('*')
      .eq('id', id)
      .single()

    if (convError || !conversation) {
      return NextResponse.json({ 
        success: false, 
        error: 'Conversation not found' 
      }, { status: 404 })
    }

    // Pobierz dane firmy jeśli jest przypisana
    let company = null
    if (conversation.company_id) {
      const { data: companyData } = await supabase
        .from('companies')
        .select('id, name, nip, address, city')
        .eq('id', conversation.company_id)
        .single()
      company = companyData
    }

    // Pobierz wiadomości dla tej konwersacji
    // Szukaj po conversation_id lub po numerze telefonu
    const { data: messages, error: msgError } = await supabase
      .from('whatsapp_messages')
      .select('*')
      .or(`conversation_id.eq.${id},from_number.eq.${conversation.contact_phone},to_number.eq.${conversation.contact_phone}`)
      .order('created_at', { ascending: true })

    if (msgError) {
      console.error('[v0] Error fetching messages:', msgError)
    }

    // Oznacz jako przeczytane
    if (conversation.unread_count > 0) {
      await supabase
        .from('conversations')
        .update({ unread_count: 0, updated_at: new Date().toISOString() })
        .eq('id', id)
    }

    // Przypisz conversation_id do wiadomości jeśli nie mają
    const messagesWithoutConvId = (messages || []).filter(m => !m.conversation_id)
    if (messagesWithoutConvId.length > 0) {
      await supabase
        .from('whatsapp_messages')
        .update({ conversation_id: id })
        .in('id', messagesWithoutConvId.map(m => m.id))
    }

    return NextResponse.json({
      success: true,
      conversation: {
        ...conversation,
        company
      },
      messages: messages || []
    })
  } catch (error) {
    console.error('[v0] Error in conversation detail API:', error)
    return NextResponse.json({ 
      success: false, 
      error: 'Internal server error' 
    }, { status: 500 })
  }
}

// PATCH /api/ai-center/conversations/[id] - aktualizuj konwersację
export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params
    const body = await request.json()
    
    const { status, assigned_to_user_id, unread_count } = body

    const updateData: Record<string, any> = {
      updated_at: new Date().toISOString()
    }

    if (status !== undefined) updateData.status = status
    if (assigned_to_user_id !== undefined) updateData.assigned_to_user_id = assigned_to_user_id
    if (unread_count !== undefined) updateData.unread_count = unread_count

    const { data: conversation, error } = await supabase
      .from('conversations')
      .update(updateData)
      .eq('id', id)
      .select()
      .single()

    if (error) {
      return NextResponse.json({ success: false, error: error.message }, { status: 500 })
    }

    return NextResponse.json({ success: true, conversation })
  } catch (error) {
    console.error('[v0] Error updating conversation:', error)
    return NextResponse.json({ success: false, error: 'Internal server error' }, { status: 500 })
  }
}

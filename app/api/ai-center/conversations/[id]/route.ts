import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireRowCompanyAccess } from '@/lib/auth/company-access'

// Helper: Check if user can access this conversation's company
async function canUserAccessConversation(
  supabase: ReturnType<typeof createServiceRoleClient>,
  userId: string,
  userRole: string,
  companyId: string | null
): Promise<boolean> {
  // Super admin can access everything
  if (userRole === 'super_admin') {
    return true
  }
  
  // Conversations without company_id are only visible to super_admin
  if (!companyId) {
    return false
  }
  
  // Check if user has access to this company via company_users
  const { data: access } = await supabase
    .from('company_users')
    .select('id')
    .eq('user_id', userId)
    .eq('company_id', companyId)
    .limit(1)
  
  return (access && access.length > 0) || false
}

// GET /api/ai-center/conversations/[id] - szczegóły konwersacji z wiadomościami
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id: __id } = await params
  const __g = await requireRowCompanyAccess('conversations', __id)
  if (__g.error) return __g.error
  const __u = { user: __g.access.user }
  try {
    const supabase = createServiceRoleClient()
    const { id } = await params
    const { searchParams } = new URL(request.url)
    const userId = __u.user.id
    const userRole = __u.user.role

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

    // SECURITY: Check if user can access this conversation
    if (userId) {
      const canAccess = await canUserAccessConversation(
        supabase, 
        userId, 
        userRole, 
        conversation.company_id
      )
      
      if (!canAccess) {
        return NextResponse.json({ 
          success: false, 
          error: 'Access denied to this conversation' 
        }, { status: 403 })
      }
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
    let msgQuery = supabase
      .from('whatsapp_messages')
      .select('*')
      .or(`conversation_id.eq.${id},from_number.eq.${conversation.contact_phone},to_number.eq.${conversation.contact_phone}`)
    // Tylko wiadomości firmy tej rozmowy (ten sam numer mógł pisać też z innymi firmami)
    if (userRole !== 'super_admin') msgQuery = msgQuery.eq('company_id', conversation.company_id)
    const { data: messages, error: msgError } = await msgQuery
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
  const { id: __id } = await params
  const __g = await requireRowCompanyAccess('conversations', __id)
  if (__g.error) return __g.error
  const __u = { user: __g.access.user }
  try {
    const supabase = createServiceRoleClient()
    const { id } = await params
    const body = await request.json()
    
    const { status, assigned_to_user_id, unread_count } = body
    const user_id = __u.user.id
    const user_role = __u.user.role

    // SECURITY: First get the conversation to check access
    const { data: existing } = await supabase
      .from('conversations')
      .select('company_id')
      .eq('id', id)
      .single()
    
    if (existing && user_id) {
      const canAccess = await canUserAccessConversation(
        supabase,
        user_id,
        user_role || '',
        existing.company_id
      )
      
      if (!canAccess) {
        return NextResponse.json({ 
          success: false, 
          error: 'Access denied' 
        }, { status: 403 })
      }
    }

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

import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { jsonError, requireRowCompanyAccess, type CompanyAccess } from '@/lib/auth/company-access'

import { CONVERSATIONS_DENIED, readsConversations } from '@/lib/ai-center/access'
import { syncConversations } from '@/lib/ai-center/sync'
import { isHiddenTopic } from '@/lib/si-msk/accountant-core'
import { safeErrorStatus, safeErrorText } from '@/lib/security/safe-error'

/** Rozmowy klientów w Centrum AI: tylko superadmin albo księgowa tej firmy (F-2, przegląd 15.12). */
function accountantOfConversation(a: CompanyAccess): boolean {
  if (a.isSuperAdmin) return true
  const roles = a.roles?.length ? a.roles : [a.role]
  return roles.some(r => r === 'accountant' || r === 'accountant_admin')
}

// Helper: Check if user can access this conversation's company
async function canUserAccessConversation(
  supabase: ReturnType<typeof createServiceRoleClient>,
  userId: string,
  userRole: string,
  companyId: string | null,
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
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id: __id } = await params
  const __g = await requireRowCompanyAccess('conversations', __id)
  if (__g.error) return __g.error
  if (!accountantOfConversation(__g.access)) return apiError(404, 'conversation_not_found')
  if (!readsConversations(__g.access)) return jsonError(403, CONVERSATIONS_DENIED)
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
      return NextResponse.json(
        {
          success: false,
          error: 'Conversation not found',
        },
        { status: 404 },
      )
    }

    // SECURITY: Check if user can access this conversation
    if (userId) {
      const canAccess = await canUserAccessConversation(supabase, userId, userRole, conversation.company_id)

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

    // Wiadomości tej rozmowy (jedna rozmowa = numer + firma); najpierw dopisujemy nowe
    await syncConversations(supabase)
    const { data: rawMessages, error: msgError } = await supabase
      .from('whatsapp_messages')
      .select('*')
      .eq('conversation_id', id)
      .order('created_at', { ascending: true })

    if (msgError) {
      console.error('Error fetching messages:', msgError)
    }
    // Księgowa nie widzi pytań o obsługę programu, pogaduszek i treści nieprzyzwoitych (zostają dla superadmina)
    const messages =
      userRole === 'super_admin' ? (rawMessages ?? []) : (rawMessages ?? []).filter(m => !isHiddenTopic(m.topic))

    // Oznacz jako przeczytane
    if (conversation.unread_count > 0) {
      await supabase
        .from('conversations')
        .update({ unread_count: 0, updated_at: new Date().toISOString() })
        .eq('id', id)
    }

    return NextResponse.json({
      success: true,
      conversation: {
        ...conversation,
        company,
      },
      messages: messages || [],
    })
  } catch (error) {
    console.error('Error in conversation detail API:', error)
    return apiError(500, 'server')
  }
}

// PATCH /api/ai-center/conversations/[id] - aktualizuj konwersację
export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id: __id } = await params
  const __g = await requireRowCompanyAccess('conversations', __id, { write: true })
  if (__g.error) return __g.error
  if (!accountantOfConversation(__g.access)) return apiError(404, 'conversation_not_found')
  if (!readsConversations(__g.access)) return jsonError(403, CONVERSATIONS_DENIED)
  const __u = { user: __g.access.user }
  try {
    const supabase = createServiceRoleClient()
    const { id } = await params
    const body = await request.json()

    const { status, assigned_to_user_id, unread_count } = body
    const user_id = __u.user.id
    const user_role = __u.user.role

    // SECURITY: First get the conversation to check access
    const { data: existing } = await supabase.from('conversations').select('company_id').eq('id', id).single()

    if (existing && user_id) {
      const canAccess = await canUserAccessConversation(supabase, user_id, user_role || '', existing.company_id)

      if (!canAccess) {
        return NextResponse.json(
          {
            success: false,
            error: 'Access denied',
          },
          { status: 403 },
        )
      }
    }

    const updateData: Record<string, any> = {
      updated_at: new Date().toISOString(),
    }

    // Znane statusy, przypisanie tylko do osoby z tej firmy, licznik jako liczba (przegląd 15.12, F-11)
    if (status !== undefined) {
      if (!['active', 'archived', 'resolved', 'open', 'closed', 'pending', 'waiting'].includes(String(status)))
        return jsonError(400, 'Nieznany status rozmowy')
      updateData.status = status
    }
    if (assigned_to_user_id !== undefined) {
      if (assigned_to_user_id) {
        const { data: member } = await supabase
          .from('company_users')
          .select('id')
          .eq('company_id', __g.companyId!)
          .eq('user_id', String(assigned_to_user_id))
          .limit(1)
        if (!member?.length) return jsonError(400, 'Ta osoba nie należy do firmy')
      }
      updateData.assigned_to_user_id = assigned_to_user_id || null
    }
    if (unread_count !== undefined) {
      const n = Number(unread_count)
      if (!Number.isInteger(n) || n < 0) return jsonError(400, 'Nieprawidłowy licznik')
      updateData.unread_count = n
    }

    const { data: conversation, error } = await supabase
      .from('conversations')
      .update(updateData)
      .eq('id', id)
      .select()
      .single()

    if (error) {
      return NextResponse.json(
        { success: false, error: safeErrorText(error?.message) },
        { status: safeErrorStatus(error?.message) },
      )
    }

    return NextResponse.json({ success: true, conversation })
  } catch (error) {
    console.error('Error updating conversation:', error)
    return apiError(500, 'server')
  }
}

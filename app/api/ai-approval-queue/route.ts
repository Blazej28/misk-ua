import { NextRequest, NextResponse } from 'next/server'
import { useMetaProvider } from '@/lib/whatsapp/meta'
import { sendWhatsAppText } from '@/lib/whatsapp/send'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { updateInteractionFeedback, learnFromAccountantFeedback } from '@/lib/ai-helper'
import { requireRowCompanyAccess, requireStaff } from '@/lib/auth/company-access'

// Helper: Get user's accessible company IDs
async function getUserAccessibleCompanyIds(
  supabase: ReturnType<typeof createServiceRoleClient>, 
  userId: string, 
  userRole: string
): Promise<string[]> {
  // Super admin can access all companies
  if (userRole === 'super_admin') {
    const { data: allCompanies } = await supabase
      .from('companies')
      .select('id')
    return allCompanies?.map(c => c.id) || []
  }
  
  // For all other users, get companies they have access to via company_users
  const { data: companyUsers } = await supabase
    .from('company_users')
    .select('company_id')
    .eq('user_id', userId)
  
  return companyUsers?.map(cu => cu.company_id) || []
}

/**
 * GET /api/ai-approval-queue
 * Fetch pending AI responses awaiting accountant approval
 */
export async function GET(request: NextRequest) {
  const __u = await requireStaff()
  if (__u.error) return __u.error
  const supabase = createServiceRoleClient()
  
  try {
    const searchParams = request.nextUrl.searchParams
    const status = searchParams.get('status') || 'pending_accountant_approval'
    const companyId = searchParams.get('company_id')
    const userId = __u.user.id
    const userRole = __u.user.role
    const limit = parseInt(searchParams.get('limit') || '50')
    
    // SECURITY: Get accessible companies for user
    let accessibleCompanyIds: string[] = []
    if (userId) {
      accessibleCompanyIds = await getUserAccessibleCompanyIds(supabase, userId, userRole)
      
      // If user has no companies, return empty list
      if (accessibleCompanyIds.length === 0 && userRole !== 'super_admin') {
        return NextResponse.json({
          success: true,
          responses: [],
          count: 0,
          message: 'User has no accessible companies'
        })
      }
    }
    
    // Build query
    let query = supabase
      .from('ai_interactions')
      .select(`
        id,
        company_id,
        customer_user_id,
        customer_message,
        detected_intent,
        confidence,
        ai_draft_answer,
        status,
        created_at,
        conversation_id
      `)
      .eq('status', status)
      .order('created_at', { ascending: false })
      .limit(limit)
    
    // SECURITY: Filter by company
    if (companyId) {
      // If specific company requested, verify user has access
      if (userId && userRole !== 'super_admin' && !accessibleCompanyIds.includes(companyId)) {
        return NextResponse.json({
          success: false,
          error: 'Access denied to this company'
        }, { status: 403 })
      }
      query = query.eq('company_id', companyId)
    } else if (userId && userRole !== 'super_admin' && accessibleCompanyIds.length > 0) {
      // No specific company - filter to user's accessible companies only
      query = query.in('company_id', accessibleCompanyIds)
    }
    
    const { data: interactions, error } = await query
    
    if (error) {
      console.error('[ai-approval-queue] Error fetching interactions:', error)
      return NextResponse.json({
        success: false,
        error: 'Failed to fetch pending responses',
      }, { status: 500 })
    }
    
    // Enrich with company and user names
    const companyIds = [...new Set(interactions?.filter(i => i.company_id).map(i => i.company_id) || [])]
    const userIds = [...new Set(interactions?.filter(i => i.customer_user_id).map(i => i.customer_user_id) || [])]
    
    // Fetch company names
    let companiesMap: Record<string, string> = {}
    if (companyIds.length > 0) {
      const { data: companies } = await supabase
        .from('companies')
        .select('id, name')
        .in('id', companyIds)
      
      companiesMap = (companies || []).reduce((acc: Record<string, string>, c) => {
        acc[c.id] = c.name
        return acc
      }, {})
    }
    
    // Fetch user names
    let usersMap: Record<string, { name: string; phone: string }> = {}
    if (userIds.length > 0) {
      const { data: users } = await supabase
        .from('users')
        .select('id, name, phone')
        .in('id', userIds)
      
      usersMap = (users || []).reduce((acc: Record<string, { name: string; phone: string }>, u) => {
        acc[u.id] = { name: u.name, phone: u.phone }
        return acc
      }, {})
    }
    
    // Map to response format
    const responses = (interactions || []).map(i => ({
      id: i.id,
      company_id: i.company_id,
      company_name: i.company_id ? companiesMap[i.company_id] : null,
      customer_user_id: i.customer_user_id,
      customer_name: i.customer_user_id ? usersMap[i.customer_user_id]?.name : null,
      customer_phone: i.customer_user_id ? usersMap[i.customer_user_id]?.phone : null,
      customer_message: i.customer_message,
      detected_intent: i.detected_intent,
      confidence: i.confidence || 0,
      ai_draft_answer: i.ai_draft_answer,
      status: i.status,
      created_at: i.created_at,
      conversation_id: i.conversation_id,
    }))
    
    return NextResponse.json({
      success: true,
      responses,
      count: responses.length,
    })
    
  } catch (error) {
    console.error('[ai-approval-queue] Error:', error)
    return NextResponse.json({
      success: false,
      error: 'Internal server error',
    }, { status: 500 })
  }
}

/**
 * POST /api/ai-approval-queue
 * Handle accountant actions: approve, edit, reject, mark_good, mark_wrong
 */
export async function POST(request: NextRequest) {
  const __u = await requireStaff()
  if (__u.error) return __u.error
  const __b = await request.clone().json().catch(() => ({}))
  const __g = await requireRowCompanyAccess('ai_interactions', __b?.interactionId)
  if (__g.error) return __g.error
  const supabase = createServiceRoleClient()
  
  try {
    const body = await request.json()
    const { action, interactionId, editedAnswer, sendToClient, accountantUserId, feedbackNote } = body
    
    if (!action || !interactionId) {
      return NextResponse.json({
        success: false,
        error: 'Action and interactionId are required',
      }, { status: 400 })
    }
    
    // Get the interaction
    const { data: interaction, error: fetchError } = await supabase
      .from('ai_interactions')
      .select('*')
      .eq('id', interactionId)
      .single()
    
    if (fetchError || !interaction) {
      return NextResponse.json({
        success: false,
        error: 'Interaction not found',
      }, { status: 404 })
    }
    
    let result
    let finalAnswer: string | undefined
    let feedbackType: 'approved' | 'edited' | 'rejected' | 'marked_good' | 'marked_wrong'
    
    switch (action) {
      case 'approve':
        finalAnswer = interaction.ai_draft_answer
        feedbackType = 'approved'
        
        result = await updateInteractionFeedback(supabase, interactionId, 'approved', {
          finalAnswerSent: finalAnswer,
          accountantUserId,
          feedbackNote,
        })
        
        // Send to client via WhatsApp if requested
        if (sendToClient && finalAnswer) {
          await sendWhatsAppResponse(supabase, interaction)
        }
        break
        
      case 'edit':
        if (!editedAnswer) {
          return NextResponse.json({
            success: false,
            error: 'editedAnswer is required for edit action',
          }, { status: 400 })
        }
        
        finalAnswer = editedAnswer
        feedbackType = 'edited'
        
        result = await updateInteractionFeedback(supabase, interactionId, 'edited', {
          finalAnswerSent: finalAnswer,
          accountantUserId,
          feedbackNote,
        })
        
        // Send to client via WhatsApp if requested
        if (sendToClient) {
          await sendWhatsAppResponse(supabase, { ...interaction, ai_draft_answer: finalAnswer })
        }
        break
        
      case 'reject':
        finalAnswer = undefined
        feedbackType = 'rejected'
        
        result = await updateInteractionFeedback(supabase, interactionId, 'rejected', {
          accountantUserId,
          feedbackNote,
        })
        break
        
      case 'mark_good':
        finalAnswer = interaction.ai_draft_answer
        feedbackType = 'marked_good'
        
        result = await updateInteractionFeedback(supabase, interactionId, 'marked_good', {
          accountantUserId,
          feedbackNote,
        })
        break
        
      case 'mark_wrong':
        finalAnswer = undefined
        feedbackType = 'marked_wrong'
        
        result = await updateInteractionFeedback(supabase, interactionId, 'marked_wrong', {
          accountantUserId,
          feedbackNote,
        })
        break
        
      default:
        return NextResponse.json({
          success: false,
          error: 'Invalid action. Valid actions: approve, edit, reject, mark_good, mark_wrong',
        }, { status: 400 })
    }
    
    if (!result.success) {
      return NextResponse.json({
        success: false,
        error: result.error,
      }, { status: 500 })
    }
    
    console.log('[ai-approval-queue] accountant feedback saved:', { action, interactionId, accountantUserId })
    
    // Learn from accountant feedback
    // Only create template if we have content (for approve/edit/mark_good)
    const learningResult = await learnFromAccountantFeedback(
      supabase,
      interactionId,
      feedbackType,
      finalAnswer // Will be undefined for reject/mark_wrong, which is correct
    )
    
    if (learningResult.success) {
      console.log('[ai-approval-queue] learning completed:', { action, interactionId })
    } else {
      console.warn('[ai-approval-queue] learning failed:', learningResult.error)
    }
    
    return NextResponse.json({
      success: true,
      message: `Action ${action} completed successfully`,
      learned: learningResult.success,
    })
    
  } catch (error) {
    console.error('[ai-approval-queue] Error:', error)
    return NextResponse.json({
      success: false,
      error: 'Internal server error',
    }, { status: 500 })
  }
}

/**
 * Send WhatsApp response using Twilio
 * This is a simplified version - in production you'd want more error handling
 */
async function sendWhatsAppResponse(
  supabase: ReturnType<typeof createServiceRoleClient>,
  interaction: {
    customer_user_id?: string
    ai_draft_answer?: string
    company_id?: string
  }
): Promise<void> {
  try {
    // Get user phone number
    if (!interaction.customer_user_id) {
      console.log('[ai-approval-queue] No customer_user_id, cannot send WhatsApp')
      return
    }
    
    const { data: user } = await supabase
      .from('users')
      .select('phone')
      .eq('id', interaction.customer_user_id)
      .single()
    
    if (!user?.phone) {
      console.log('[ai-approval-queue] No phone number found for user')
      return
    }
    
    // Meta Cloud API: wysyłka i zapis w historii przez wspólną funkcję (polskie znaki zostają)
    if (useMetaProvider()) {
      const r = await sendWhatsAppText({ to: user.phone.startsWith('+') ? user.phone : `+${user.phone}`, body: interaction.ai_draft_answer || '', companyId: interaction.company_id ?? null })
      if (!r.ok) console.error('[ai-approval-queue] Meta error:', r.error)
      return
    }

    // Check if Twilio is configured
    const accountSid = process.env.TWILIO_ACCOUNT_SID
    const authToken = process.env.TWILIO_AUTH_TOKEN
    const fromNumber = process.env.TWILIO_WHATSAPP_NUMBER
    
    if (!accountSid || !authToken || !fromNumber) {
      console.log('[ai-approval-queue] Twilio not configured')
      return
    }
    
    // Format phone number
    const toNumber = user.phone.startsWith('+') ? user.phone : `+${user.phone}`
    const toWhatsApp = `whatsapp:${toNumber}`
    const fromWhatsApp = fromNumber.startsWith('whatsapp:') ? fromNumber : `whatsapp:${fromNumber}`
    
    // Sanitize message (remove Polish diacritics for Twilio)
    const message = (interaction.ai_draft_answer || '')
      .replace(/ą/g, 'a').replace(/Ą/g, 'A')
      .replace(/ć/g, 'c').replace(/Ć/g, 'C')
      .replace(/ę/g, 'e').replace(/Ę/g, 'E')
      .replace(/ł/g, 'l').replace(/Ł/g, 'L')
      .replace(/ń/g, 'n').replace(/Ń/g, 'N')
      .replace(/ó/g, 'o').replace(/Ó/g, 'O')
      .replace(/ś/g, 's').replace(/Ś/g, 'S')
      .replace(/ź/g, 'z').replace(/Ź/g, 'Z')
      .replace(/ż/g, 'z').replace(/Ż/g, 'Z')
    
    // Send via Twilio API
    const twilioUrl = `https://api.twilio.com/2010-04-01/Accounts/${accountSid}/Messages.json`
    const auth = Buffer.from(`${accountSid}:${authToken}`).toString('base64')
    
    const formData = new URLSearchParams()
    formData.append('From', fromWhatsApp)
    formData.append('To', toWhatsApp)
    formData.append('Body', message)
    
    const response = await fetch(twilioUrl, {
      method: 'POST',
      headers: {
        'Authorization': `Basic ${auth}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: formData.toString(),
    })
    
    if (response.ok) {
      console.log('[ai-approval-queue] WhatsApp message sent successfully')
      
      // Log outgoing message to database
      await supabase.from('whatsapp_messages').insert({
        from_number: fromWhatsApp,
        to_number: toWhatsApp,
        body: message,
        direction: 'outgoing',
        status: 'sent',
        user_phone: toNumber,
        company_id: interaction.company_id,
      })
    } else {
      const errorText = await response.text()
      console.error('[ai-approval-queue] Twilio error:', errorText)
    }
    
  } catch (error) {
    console.error('[ai-approval-queue] Error sending WhatsApp:', error)
  }
}

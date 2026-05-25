/**
 * AI Response Helper
 * 
 * Handles AI confidence-based response logic:
 * - If confidence >= threshold: AI can respond automatically
 * - If confidence < threshold: AI creates draft for accountant review
 */

import type { 
  AIResponseStatus, 
  AIAnswerSource, 
  AccountantFeedbackType,
  ClientFeedbackType 
} from '@/lib/types'

// Default threshold if not set in database
const DEFAULT_CONFIDENCE_THRESHOLD = 70

// Words that indicate client confirmed the response
const CLIENT_CONFIRM_PATTERNS = [
  'dziękuję', 'dziekuje', 'ok', 'okej', 'okay', 'rozumiem', 
  'super', 'jasne', 'świetnie', 'dzięki', 'dzieki', 'spoko',
  'dobrze', 'fajnie', 'git', 'git', 'tak', 'zgadza się'
]

// Words that indicate client questioned the response
const CLIENT_QUESTION_PATTERNS = [
  'nie rozumiem', 'to się nie zgadza', 'nie zgadza', 'dlaczego',
  'ale', 'chyba źle', 'chyba zle', 'to nie tak', 'mam inaczej',
  'błąd', 'blad', 'pomyłka', 'pomylka', 'nieprawda', 'nie prawda',
  'co to za', 'skąd', 'czemu', 'jak to', 'nie wiem', 'nie zgadzam'
]

export interface AIResponseDecision {
  shouldAutoSend: boolean
  status: AIResponseStatus
  answerSource?: AIAnswerSource
}

/**
 * Determines whether AI should auto-send response based on confidence threshold
 */
export function getAIResponseDecision(
  confidence: number,
  threshold: number = DEFAULT_CONFIDENCE_THRESHOLD
): AIResponseDecision {
  if (confidence >= threshold) {
    return {
      shouldAutoSend: true,
      status: 'auto_sent',
      answerSource: 'ai_auto',
    }
  }
  
  return {
    shouldAutoSend: false,
    status: 'pending_accountant_approval',
    answerSource: undefined,
  }
}

/**
 * Get AI settings from database or return defaults
 */
export async function getAISettings(supabase: any): Promise<{
  confidenceThreshold: number
  enableAutoReply: boolean
}> {
  try {
    const { data: settings } = await supabase
      .from('ai_settings')
      .select('key, value')
      .in('key', ['ai_auto_reply_confidence_threshold', 'ai_enable_auto_reply'])
    
    const settingsMap = (settings || []).reduce((acc: Record<string, string>, s: any) => {
      acc[s.key] = s.value
      return acc
    }, {})
    
    return {
      confidenceThreshold: parseInt(settingsMap['ai_auto_reply_confidence_threshold'] || '70'),
      enableAutoReply: settingsMap['ai_enable_auto_reply'] !== 'false',
    }
  } catch (error) {
    console.error('[ai-helper] Error fetching AI settings:', error)
    return {
      confidenceThreshold: DEFAULT_CONFIDENCE_THRESHOLD,
      enableAutoReply: true,
    }
  }
}

/**
 * Analyze client message to detect feedback type
 */
export function detectClientFeedback(message: string): ClientFeedbackType | null {
  const lowerMessage = message.toLowerCase().trim()
  
  // Check for confirmation patterns
  for (const pattern of CLIENT_CONFIRM_PATTERNS) {
    if (lowerMessage.includes(pattern) || lowerMessage === pattern) {
      return 'confirmed'
    }
  }
  
  // Check for questioning patterns
  for (const pattern of CLIENT_QUESTION_PATTERNS) {
    if (lowerMessage.includes(pattern)) {
      return 'questioned'
    }
  }
  
  return null
}

/**
 * Record AI interaction for analytics
 */
export async function recordAIInteraction(
  supabase: any,
  data: {
    companyId?: string
    customerUserId?: string
    accountantUserId?: string
    conversationId?: string
    messageId?: string
    customerMessage: string
    detectedIntent?: string
    confidence: number
    aiDraftAnswer?: string
    finalAnswerSent?: string
    answerSource?: AIAnswerSource
    status: AIResponseStatus
    responseTimeMs?: number
  }
): Promise<{ success: boolean; interactionId?: string; error?: string }> {
  try {
    const { data: interaction, error } = await supabase
      .from('ai_interactions')
      .insert({
        company_id: data.companyId,
        customer_user_id: data.customerUserId,
        accountant_user_id: data.accountantUserId,
        conversation_id: data.conversationId,
        message_id: data.messageId,
        customer_message: data.customerMessage,
        detected_intent: data.detectedIntent,
        confidence: data.confidence,
        ai_draft_answer: data.aiDraftAnswer,
        final_answer_sent: data.finalAnswerSent,
        answer_source: data.answerSource,
        status: data.status,
        response_time_ms: data.responseTimeMs,
      })
      .select('id')
      .single()
    
    if (error) {
      console.error('[ai-helper] Error recording interaction:', error)
      return { success: false, error: error.message }
    }
    
    return { success: true, interactionId: interaction?.id }
  } catch (error) {
    console.error('[ai-helper] Error recording interaction:', error)
    return { success: false, error: 'Unknown error' }
  }
}

/**
 * Update AI interaction with accountant feedback
 */
export async function updateInteractionFeedback(
  supabase: any,
  interactionId: string,
  feedback: AccountantFeedbackType,
  data?: {
    finalAnswerSent?: string
    accountantUserId?: string
    feedbackNote?: string
  }
): Promise<{ success: boolean; error?: string }> {
  try {
    // Map feedback to status and answer source
    let status: AIResponseStatus = 'sent_to_client'
    let answerSource: AIAnswerSource | undefined
    
    switch (feedback) {
      case 'approved':
        status = 'approved_by_accountant'
        answerSource = 'accountant_approved'
        break
      case 'edited':
        status = 'edited_by_accountant'
        answerSource = 'accountant_edited'
        break
      case 'rejected':
        status = 'rejected_by_accountant'
        answerSource = 'accountant_manual'
        break
      case 'marked_good':
      case 'marked_wrong':
        // These don't change status, just record feedback
        break
    }
    
    const updateData: Record<string, unknown> = {
      accountant_feedback: feedback,
      status,
    }
    
    if (answerSource) updateData.answer_source = answerSource
    if (data?.finalAnswerSent) updateData.final_answer_sent = data.finalAnswerSent
    if (data?.accountantUserId) updateData.accountant_user_id = data.accountantUserId
    if (data?.feedbackNote) updateData.accountant_feedback_note = data.feedbackNote
    
    const { error } = await supabase
      .from('ai_interactions')
      .update(updateData)
      .eq('id', interactionId)
    
    if (error) {
      console.error('[ai-helper] Error updating interaction feedback:', error)
      return { success: false, error: error.message }
    }
    
    return { success: true }
  } catch (error) {
    console.error('[ai-helper] Error updating interaction feedback:', error)
    return { success: false, error: 'Unknown error' }
  }
}

/**
 * Update AI interaction with client feedback
 */
export async function updateClientFeedback(
  supabase: any,
  interactionId: string,
  feedback: ClientFeedbackType
): Promise<{ success: boolean; error?: string }> {
  try {
    const status: AIResponseStatus = feedback === 'confirmed' 
      ? 'client_confirmed' 
      : 'client_questioned'
    
    const { error } = await supabase
      .from('ai_interactions')
      .update({
        client_feedback: feedback,
        status,
      })
      .eq('id', interactionId)
    
    if (error) {
      console.error('[ai-helper] Error updating client feedback:', error)
      return { success: false, error: error.message }
    }
    
    return { success: true }
  } catch (error) {
    console.error('[ai-helper] Error updating client feedback:', error)
    return { success: false, error: 'Unknown error' }
  }
}

/**
 * Normalize phrase for phrase stats
 */
export function normalizePhrase(phrase: string): string {
  return phrase
    .toLowerCase()
    .trim()
    .replace(/[^\w\sąćęłńóśźżĄĆĘŁŃÓŚŹŻ]/g, '')
    .replace(/\s+/g, ' ')
}

/**
 * Extract keywords from message for phrase stats
 */
export function extractKeywords(message: string): string[] {
  const stopWords = new Set([
    'i', 'że', 'czy', 'mam', 'jest', 'do', 'na', 'w', 'się', 'mi',
    'ale', 'to', 'nie', 'co', 'jak', 'tak', 'jeszcze', 'już', 'tylko',
    'bo', 'z', 'za', 'od', 'po', 'przy', 'bez', 'dla', 'przez', 'o',
    'a', 'ten', 'ta', 'te', 'tej', 'tego', 'tym', 'tych',
  ])
  
  const words = normalizePhrase(message)
    .split(' ')
    .filter(w => w.length > 2 && !stopWords.has(w))
  
  return [...new Set(words)]
}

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
        status = 'marked_good_by_accountant'
        answerSource = 'accountant_approved'
        break
      case 'marked_wrong':
        status = 'marked_wrong_by_accountant'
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

// ============================================================================
// AI LEARNING FUNCTIONS
// ============================================================================

/**
 * Scoring constants for learning
 */
const LEARNING_SCORES = {
  approved: 5,
  edited: 2,
  marked_good: 3,
  rejected: -8,
  marked_wrong: -10,
}

/**
 * Normalize template text for comparison
 */
export function normalizeTemplateText(text: string): string {
  return text
    .toLowerCase()
    .trim()
    .replace(/\s+/g, ' ')
}

/**
 * Learn from accountant feedback on AI response
 * Updates intent patterns, phrase stats, and response templates
 */
export async function learnFromAccountantFeedback(
  supabase: any,
  interactionId: string,
  feedback: AccountantFeedbackType,
  finalAnswer?: string
): Promise<{ success: boolean; error?: string }> {
  console.log('[ai-learning] learning from feedback:', { interactionId, feedback, hasFinalAnswer: !!finalAnswer })
  
  try {
    // 1. Fetch the interaction
    const { data: interaction, error: fetchError } = await supabase
      .from('ai_interactions')
      .select('*')
      .eq('id', interactionId)
      .single()
    
    if (fetchError || !interaction) {
      console.error('[ai-learning] Failed to fetch interaction:', fetchError)
      return { success: false, error: 'Interaction not found' }
    }
    
    const { detected_intent, confidence, company_id, accountant_user_id, ai_draft_answer } = interaction
    
    // 2. Update intent learning stats if we have a detected intent
    if (detected_intent) {
      await updateIntentLearningStats(supabase, detected_intent, feedback, confidence || 0)
    }
    
    // 3. Handle response template based on feedback
    const answerToSave = finalAnswer || ai_draft_answer
    
    if (answerToSave && detected_intent) {
      switch (feedback) {
        case 'approved':
          // AI answer was good - save/update template with positive stats
          await saveOrUpdateResponseTemplate(supabase, {
            intentKey: detected_intent,
            companyId: company_id,
            templateText: answerToSave,
            sourceInteractionId: interactionId,
            accountantUserId: accountant_user_id,
            feedback: 'approved',
            confidence: confidence || 0,
          })
          break
          
        case 'edited':
          // Accountant edited the answer - save edited version as new template
          if (finalAnswer) {
            await saveOrUpdateResponseTemplate(supabase, {
              intentKey: detected_intent,
              companyId: company_id,
              templateText: finalAnswer,
              sourceInteractionId: interactionId,
              accountantUserId: accountant_user_id,
              feedback: 'edited',
              confidence: confidence || 0,
            })
          }
          break
          
        case 'rejected':
        case 'marked_wrong':
          // Reject the template that was used (if any)
          await updateTemplateRejection(supabase, detected_intent, company_id, answerToSave)
          break
          
        case 'marked_good':
          // Similar to approved but without sending to client
          await saveOrUpdateResponseTemplate(supabase, {
            intentKey: detected_intent,
            companyId: company_id,
            templateText: answerToSave,
            sourceInteractionId: interactionId,
            accountantUserId: accountant_user_id,
            feedback: 'marked_good',
            confidence: confidence || 0,
          })
          break
      }
    }
    
    return { success: true }
  } catch (error) {
    console.error('[ai-learning] Error learning from feedback:', error)
    return { success: false, error: 'Unknown error' }
  }
}

/**
 * Update AI intent pattern learning statistics
 */
export async function updateIntentLearningStats(
  supabase: any,
  intentKey: string,
  feedback: AccountantFeedbackType,
  confidence: number
): Promise<{ success: boolean; error?: string }> {
  console.log('[ai-learning] updating intent stats:', { intentKey, feedback, confidence })
  
  try {
    // Fetch current pattern stats
    const { data: pattern, error: fetchError } = await supabase
      .from('ai_intent_patterns')
      .select('usage_count, avg_confidence, success_rate, wrong_classification_count')
      .eq('intent_key', intentKey)
      .single()
    
    if (fetchError || !pattern) {
      console.log('[ai-learning] Intent pattern not found:', intentKey)
      return { success: false, error: 'Intent pattern not found' }
    }
    
    // Calculate new values
    const currentUsage = pattern.usage_count || 0
    const currentAvgConf = parseFloat(pattern.avg_confidence) || 0
    const currentSuccessRate = parseFloat(pattern.success_rate) || 50
    const currentWrongCount = pattern.wrong_classification_count || 0
    
    const newUsageCount = currentUsage + 1
    
    // Update running average confidence
    const newAvgConfidence = ((currentAvgConf * currentUsage) + confidence) / newUsageCount
    
    // Update success rate with scoring
    const score = LEARNING_SCORES[feedback] || 0
    let newSuccessRate = currentSuccessRate + score
    
    // Clamp success rate between 0 and 100
    newSuccessRate = Math.max(0, Math.min(100, newSuccessRate))
    
    // Update wrong classification count
    const isWrong = feedback === 'rejected' || feedback === 'marked_wrong'
    const newWrongCount = isWrong ? currentWrongCount + 1 : currentWrongCount
    
    // Update the pattern
    const { error: updateError } = await supabase
      .from('ai_intent_patterns')
      .update({
        usage_count: newUsageCount,
        avg_confidence: newAvgConfidence,
        success_rate: newSuccessRate,
        wrong_classification_count: newWrongCount,
        last_used_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      })
      .eq('intent_key', intentKey)
    
    if (updateError) {
      console.error('[ai-learning] Failed to update intent stats:', updateError)
      return { success: false, error: updateError.message }
    }
    
    console.log('[ai-learning] updated intent stats:', { 
      intentKey, 
      newUsageCount, 
      newSuccessRate: newSuccessRate.toFixed(2),
      newAvgConfidence: newAvgConfidence.toFixed(2)
    })
    
    return { success: true }
  } catch (error) {
    console.error('[ai-learning] Error updating intent stats:', error)
    return { success: false, error: 'Unknown error' }
  }
}

/**
 * Save or update AI response template
 */
export async function saveOrUpdateResponseTemplate(
  supabase: any,
  data: {
    intentKey: string
    companyId?: string
    templateText: string
    sourceInteractionId?: string
    accountantUserId?: string
    feedback: AccountantFeedbackType
    confidence: number
  }
): Promise<{ success: boolean; templateId?: string; error?: string }> {
  const normalizedText = normalizeTemplateText(data.templateText)
  
  console.log('[ai-learning] saving response template:', { 
    intentKey: data.intentKey, 
    companyId: data.companyId,
    feedback: data.feedback,
    textLength: data.templateText.length 
  })
  
  try {
    // Check if similar template exists for this intent and company
    const { data: existingTemplates, error: searchError } = await supabase
      .from('ai_response_templates')
      .select('*')
      .eq('intent_key', data.intentKey)
      .eq('company_id', data.companyId || null)
      .eq('is_active', true)
    
    if (searchError) {
      console.error('[ai-learning] Error searching templates:', searchError)
    }
    
    // Find matching template by normalized text
    const matchingTemplate = (existingTemplates || []).find((t: any) => 
      normalizeTemplateText(t.template_text) === normalizedText
    )
    
    if (matchingTemplate) {
      // Update existing template counters
      const updates: Record<string, any> = {
        usage_count: (matchingTemplate.usage_count || 0) + 1,
        updated_at: new Date().toISOString(),
        last_used_at: new Date().toISOString(),
      }
      
      // Update specific counter based on feedback
      switch (data.feedback) {
        case 'approved':
          updates.approved_count = (matchingTemplate.approved_count || 0) + 1
          break
        case 'edited':
          updates.edited_count = (matchingTemplate.edited_count || 0) + 1
          break
        case 'marked_good':
          updates.approved_count = (matchingTemplate.approved_count || 0) + 1
          break
      }
      
      // Recalculate success rate
      const totalPositive = (updates.approved_count || matchingTemplate.approved_count || 0)
      const totalNegative = (matchingTemplate.rejected_count || 0)
      const total = totalPositive + totalNegative + (matchingTemplate.edited_count || 0)
      if (total > 0) {
        updates.success_rate = ((totalPositive + (matchingTemplate.edited_count || 0) * 0.5) / total) * 100
      }
      
      // Update running average confidence
      const currentUsage = matchingTemplate.usage_count || 0
      const currentAvgConf = parseFloat(matchingTemplate.avg_confidence) || 0
      updates.avg_confidence = ((currentAvgConf * currentUsage) + data.confidence) / (currentUsage + 1)
      
      const { error: updateError } = await supabase
        .from('ai_response_templates')
        .update(updates)
        .eq('id', matchingTemplate.id)
      
      if (updateError) {
        console.error('[ai-learning] Failed to update template:', updateError)
        return { success: false, error: updateError.message }
      }
      
      console.log('[ai-learning] saved response template (updated):', { templateId: matchingTemplate.id })
      return { success: true, templateId: matchingTemplate.id }
    }
    
    // Create new template
    const newTemplate = {
      intent_key: data.intentKey,
      company_id: data.companyId || null,
      template_text: data.templateText,
      source_interaction_id: data.sourceInteractionId || null,
      created_by_accountant_id: data.accountantUserId || null,
      usage_count: 1,
      approved_count: data.feedback === 'approved' || data.feedback === 'marked_good' ? 1 : 0,
      edited_count: data.feedback === 'edited' ? 1 : 0,
      rejected_count: 0,
      success_rate: data.feedback === 'approved' || data.feedback === 'marked_good' ? 100 : 
                    data.feedback === 'edited' ? 50 : 0,
      avg_confidence: data.confidence,
      is_active: true,
      is_global: !data.companyId, // Global if no company specified
      last_used_at: new Date().toISOString(),
    }
    
    const { data: inserted, error: insertError } = await supabase
      .from('ai_response_templates')
      .insert(newTemplate)
      .select('id')
      .single()
    
    if (insertError) {
      console.error('[ai-learning] Failed to insert template:', insertError)
      return { success: false, error: insertError.message }
    }
    
    console.log('[ai-learning] saved response template (new):', { templateId: inserted?.id })
    return { success: true, templateId: inserted?.id }
  } catch (error) {
    console.error('[ai-learning] Error saving template:', error)
    return { success: false, error: 'Unknown error' }
  }
}

/**
 * Update template rejection counters
 */
async function updateTemplateRejection(
  supabase: any,
  intentKey: string,
  companyId: string | null,
  templateText: string
): Promise<void> {
  const normalizedText = normalizeTemplateText(templateText)
  
  try {
    // Find matching template
    const { data: templates } = await supabase
      .from('ai_response_templates')
      .select('*')
      .eq('intent_key', intentKey)
      .eq('is_active', true)
    
    const matchingTemplate = (templates || []).find((t: any) => 
      normalizeTemplateText(t.template_text) === normalizedText &&
      (t.company_id === companyId || t.is_global)
    )
    
    if (matchingTemplate) {
      const newRejectedCount = (matchingTemplate.rejected_count || 0) + 1
      const totalPositive = (matchingTemplate.approved_count || 0)
      const totalNegative = newRejectedCount
      const total = totalPositive + totalNegative + (matchingTemplate.edited_count || 0)
      
      const newSuccessRate = total > 0 
        ? ((totalPositive + (matchingTemplate.edited_count || 0) * 0.5) / total) * 100 
        : 0
      
      // Deactivate template if success rate drops too low
      const shouldDeactivate = newSuccessRate < 20 && total >= 5
      
      await supabase
        .from('ai_response_templates')
        .update({
          rejected_count: newRejectedCount,
          success_rate: newSuccessRate,
          is_active: !shouldDeactivate,
          updated_at: new Date().toISOString(),
        })
        .eq('id', matchingTemplate.id)
      
      console.log('[ai-learning] updated template rejection:', { 
        templateId: matchingTemplate.id, 
        newSuccessRate: newSuccessRate.toFixed(2),
        deactivated: shouldDeactivate 
      })
    }
  } catch (error) {
    console.error('[ai-learning] Error updating template rejection:', error)
  }
}

/**
 * Get best response template for an intent
 * Prioritizes company-specific templates, then global ones
 */
export async function getBestResponseTemplate(
  supabase: any,
  intentKey: string,
  companyId?: string
): Promise<{ template: string; templateId: string; confidence: number } | null> {
  console.log('[ai-learning] getting best template:', { intentKey, companyId })
  
  try {
    // First try company-specific template
    if (companyId) {
      const { data: companyTemplates } = await supabase
        .from('ai_response_templates')
        .select('id, template_text, avg_confidence, success_rate, usage_count')
        .eq('intent_key', intentKey)
        .eq('company_id', companyId)
        .eq('is_active', true)
        .order('success_rate', { ascending: false })
        .order('usage_count', { ascending: false })
        .order('avg_confidence', { ascending: false })
        .limit(1)
      
      if (companyTemplates && companyTemplates.length > 0) {
        const template = companyTemplates[0]
        console.log('[ai-learning] selected best template (company-specific):', { 
          templateId: template.id,
          successRate: template.success_rate,
          usageCount: template.usage_count
        })
        return {
          template: template.template_text,
          templateId: template.id,
          confidence: parseFloat(template.avg_confidence) || 0,
        }
      }
    }
    
    // Fallback to global template
    const { data: globalTemplates } = await supabase
      .from('ai_response_templates')
      .select('id, template_text, avg_confidence, success_rate, usage_count')
      .eq('intent_key', intentKey)
      .eq('is_global', true)
      .eq('is_active', true)
      .order('success_rate', { ascending: false })
      .order('usage_count', { ascending: false })
      .order('avg_confidence', { ascending: false })
      .limit(1)
    
    if (globalTemplates && globalTemplates.length > 0) {
      const template = globalTemplates[0]
      console.log('[ai-learning] selected best template (global):', { 
        templateId: template.id,
        successRate: template.success_rate,
        usageCount: template.usage_count
      })
      return {
        template: template.template_text,
        templateId: template.id,
        confidence: parseFloat(template.avg_confidence) || 0,
      }
    }
    
    console.log('[ai-learning] no template found for intent:', intentKey)
    return null
  } catch (error) {
    console.error('[ai-learning] Error getting best template:', error)
    return null
  }
}

/**
 * Update template with client feedback
 */
export async function updateTemplateClientFeedback(
  supabase: any,
  templateId: string,
  feedback: ClientFeedbackType
): Promise<{ success: boolean; error?: string }> {
  try {
    const { data: template } = await supabase
      .from('ai_response_templates')
      .select('client_confirmed_count, client_questioned_count, success_rate')
      .eq('id', templateId)
      .single()
    
    if (!template) {
      return { success: false, error: 'Template not found' }
    }
    
    const updates: Record<string, any> = {
      updated_at: new Date().toISOString(),
    }
    
    if (feedback === 'confirmed') {
      updates.client_confirmed_count = (template.client_confirmed_count || 0) + 1
      // Slightly boost success rate for client confirmation
      updates.success_rate = Math.min(100, (parseFloat(template.success_rate) || 50) + 1)
    } else if (feedback === 'questioned') {
      updates.client_questioned_count = (template.client_questioned_count || 0) + 1
      // Slightly reduce success rate for client questioning
      updates.success_rate = Math.max(0, (parseFloat(template.success_rate) || 50) - 2)
    }
    
    await supabase
      .from('ai_response_templates')
      .update(updates)
      .eq('id', templateId)
    
    return { success: true }
  } catch (error) {
    console.error('[ai-learning] Error updating template client feedback:', error)
    return { success: false, error: 'Unknown error' }
  }
}

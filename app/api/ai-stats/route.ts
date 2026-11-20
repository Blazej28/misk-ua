
import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import type { 
  AIDashboardStats, 
  AIStatsFilters, 
  AIFrequentQuestion, 
  AIResponseToImprove,
  AIIntentPattern,
  AIPhraseStats,
  AISettings,
} from '@/lib/types'
import { requireSuperAdminUser } from '@/lib/auth/company-access'

// GET - Fetch AI statistics and data
export async function GET(request: NextRequest) {
  const __u = await requireSuperAdminUser()
  if (__u.error) return __u.error
  const { searchParams } = new URL(request.url)
  const type = searchParams.get('type')
  
  try {
    const supabase = createServiceRoleClient()
    
    switch (type) {
      case 'dashboard-stats': {
        // Get filter params
        const dateRange = searchParams.get('dateRange') || '30days'
        const companyId = searchParams.get('companyId')
        const accountantId = searchParams.get('accountantId')
        const intentType = searchParams.get('intentType')
        
        // Calculate date range
        const now = new Date()
        let startDate: Date
        switch (dateRange) {
          case 'today':
            startDate = new Date(now.setHours(0, 0, 0, 0))
            break
          case '7days':
            startDate = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000)
            break
          case '90days':
            startDate = new Date(now.getTime() - 90 * 24 * 60 * 60 * 1000)
            break
          case 'all':
            startDate = new Date('2020-01-01')
            break
          case '30days':
          default:
            startDate = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000)
        }
        
        // Build query
        let query = supabase
          .from('ai_interactions')
          .select('*')
          .gte('created_at', startDate.toISOString())
        
        if (companyId) query = query.eq('company_id', companyId)
        if (accountantId) query = query.eq('accountant_user_id', accountantId)
        if (intentType) query = query.eq('detected_intent', intentType)
        
        const { data: interactions, error } = await query
        
        if (error) {
          console.error('[ai-stats] Error fetching interactions:', error)
          // Return mock stats if table doesn't exist yet
          return NextResponse.json({
            success: true,
            stats: getMockDashboardStats(),
            isMock: true,
          })
        }
        
        // Calculate stats
        const stats = calculateDashboardStats(interactions || [])
        
        return NextResponse.json({
          success: true,
          stats,
          isMock: false,
        })
      }
      
      case 'frequent-questions': {
        const limit = parseInt(searchParams.get('limit') || '20')
        
        // Group by customer_message and count
        const { data: interactions, error } = await supabase
          .from('ai_interactions')
          .select('customer_message, detected_intent, confidence, status, answer_source, created_at')
          .order('created_at', { ascending: false })
          .limit(500)
        
        if (error) {
          console.error('[ai-stats] Error fetching questions:', error)
          return NextResponse.json({
            success: true,
            questions: getMockFrequentQuestions(),
            isMock: true,
          })
        }
        
        const questions = aggregateFrequentQuestions(interactions || [], limit)
        
        return NextResponse.json({
          success: true,
          questions,
          isMock: false,
        })
      }
      
      case 'phrase-stats': {
        const limit = parseInt(searchParams.get('limit') || '50')
        
        const { data: phrases, error } = await supabase
          .from('ai_phrase_stats')
          .select('*')
          .order('count', { ascending: false })
          .limit(limit)
        
        if (error) {
          console.error('[ai-stats] Error fetching phrases:', error)
          return NextResponse.json({
            success: true,
            phrases: getMockPhraseStats(),
            isMock: true,
          })
        }
        
        return NextResponse.json({
          success: true,
          phrases: phrases || [],
          isMock: false,
        })
      }
      
      case 'intent-patterns': {
        const { data: patterns, error } = await supabase
          .from('ai_intent_patterns')
          .select('*')
          .order('priority', { ascending: false })
        
        if (error) {
          console.error('[ai-stats] Error fetching intent patterns:', error)
          return NextResponse.json({
            success: true,
            patterns: getMockIntentPatterns(),
            isMock: true,
          })
        }
        
        return NextResponse.json({
          success: true,
          patterns: patterns || [],
          isMock: false,
        })
      }
      
      case 'responses-to-improve': {
        const limit = parseInt(searchParams.get('limit') || '20')
        
        // Fetch responses that need improvement
        const { data: responses, error } = await supabase
          .from('ai_interactions')
          .select(`
            id,
            created_at,
            company_id,
            customer_message,
            detected_intent,
            confidence,
            ai_draft_answer,
            final_answer_sent,
            status,
            accountant_feedback
          `)
          .or('confidence.lt.50,status.eq.rejected_by_accountant,status.eq.client_questioned,accountant_feedback.eq.marked_wrong,detected_intent.eq.unknown_intent')
          .order('created_at', { ascending: false })
          .limit(limit)
        
        if (error) {
          console.error('[ai-stats] Error fetching responses to improve:', error)
          return NextResponse.json({
            success: true,
            responses: getMockResponsesToImprove(),
            isMock: true,
          })
        }
        
        // Get company names
        const companyIds = [...new Set((responses || []).map(r => r.company_id).filter(Boolean))]
        let companiesMap: Record<string, string> = {}
        
        if (companyIds.length > 0) {
          const { data: companies } = await supabase
            .from('companies')
            .select('id, name')
            .in('id', companyIds)
          
          companiesMap = (companies || []).reduce((acc, c) => {
            acc[c.id] = c.name
            return acc
          }, {} as Record<string, string>)
        }
        
        const responsesToImprove: AIResponseToImprove[] = (responses || []).map(r => ({
          id: r.id,
          date: r.created_at,
          companyName: r.company_id ? companiesMap[r.company_id] : undefined,
          customerMessage: r.customer_message,
          detectedIntent: r.detected_intent,
          confidence: parseFloat(r.confidence) || 0,
          aiDraftAnswer: r.ai_draft_answer,
          finalAnswer: r.final_answer_sent,
          status: r.status,
          accountantFeedback: r.accountant_feedback,
        }))
        
        return NextResponse.json({
          success: true,
          responses: responsesToImprove,
          isMock: false,
        })
      }
      
      case 'settings': {
        const { data: settings, error } = await supabase
          .from('ai_settings')
          .select('*')
        
        if (error) {
          console.error('[ai-stats] Error fetching settings:', error)
          return NextResponse.json({
            success: true,
            settings: getDefaultSettings(),
            isMock: true,
          })
        }
        
        return NextResponse.json({
          success: true,
          settings: settings || getDefaultSettings(),
          isMock: false,
        })
      }
      
      default:
        return NextResponse.json({ 
          success: false, 
          error: 'Unknown type parameter' 
        }, { status: 400 })
    }
  } catch (error) {
    console.error('[ai-stats] GET error:', error)
    return NextResponse.json({ 
      success: false, 
      error: 'Internal server error' 
    }, { status: 500 })
  }
}

// POST - Update AI settings or add data
export async function POST(request: NextRequest) {
  const __u = await requireSuperAdminUser()
  if (__u.error) return __u.error
  try {
    const body = await request.json()
    const { action } = body
    const supabase = createServiceRoleClient()
    
    switch (action) {
      case 'update-setting': {
        const { key, value } = body
        
        if (!key) {
          return NextResponse.json({ success: false, error: 'Key is required' })
        }
        
        const { error } = await supabase
          .from('ai_settings')
          .upsert({
            key,
            value: String(value),
            updated_at: new Date().toISOString(),
          }, { onConflict: 'key' })
        
        if (error) {
          console.error('[ai-stats] Error updating setting:', error)
          return NextResponse.json({ success: false, error: error.message })
        }
        
        return NextResponse.json({ success: true })
      }
      
      case 'record-interaction': {
        const { 
          companyId, customerUserId, accountantUserId, conversationId, messageId,
          customerMessage, detectedIntent, confidence, aiDraftAnswer, finalAnswerSent,
          answerSource, status, accountantFeedback, clientFeedback, responseTimeMs
        } = body
        
        const { data, error } = await supabase
          .from('ai_interactions')
          .insert({
            company_id: companyId,
            customer_user_id: customerUserId,
            accountant_user_id: accountantUserId,
            conversation_id: conversationId,
            message_id: messageId,
            customer_message: customerMessage,
            detected_intent: detectedIntent,
            confidence,
            ai_draft_answer: aiDraftAnswer,
            final_answer_sent: finalAnswerSent,
            answer_source: answerSource,
            status,
            accountant_feedback: accountantFeedback,
            client_feedback: clientFeedback,
            response_time_ms: responseTimeMs,
          })
          .select()
          .single()
        
        if (error) {
          console.error('[ai-stats] Error recording interaction:', error)
          return NextResponse.json({ success: false, error: error.message })
        }
        
        // Update phrase stats
        if (customerMessage) {
          await updatePhraseStats(supabase, customerMessage, detectedIntent, companyId, customerUserId)
        }
        
        // Update intent pattern stats
        if (detectedIntent) {
          await updateIntentStats(supabase, detectedIntent, confidence, status)
        }
        
        return NextResponse.json({ success: true, interaction: data })
      }
      
      case 'update-interaction-status': {
        const { interactionId, status, accountantFeedback, accountantFeedbackNote, clientFeedback, finalAnswerSent, answerSource, accountantUserId } = body
        
        const updateData: Record<string, unknown> = { status }
        if (accountantFeedback) updateData.accountant_feedback = accountantFeedback
        if (accountantFeedbackNote) updateData.accountant_feedback_note = accountantFeedbackNote
        if (clientFeedback) updateData.client_feedback = clientFeedback
        if (finalAnswerSent) updateData.final_answer_sent = finalAnswerSent
        if (answerSource) updateData.answer_source = answerSource
        if (accountantUserId) updateData.accountant_user_id = accountantUserId
        
        const { error } = await supabase
          .from('ai_interactions')
          .update(updateData)
          .eq('id', interactionId)
        
        if (error) {
          console.error('[ai-stats] Error updating interaction:', error)
          return NextResponse.json({ success: false, error: error.message })
        }
        
        return NextResponse.json({ success: true })
      }
      
      case 'add-to-pattern': {
        const { intentKey, phrase, keywords } = body
        
        // Get existing pattern
        const { data: pattern, error: fetchError } = await supabase
          .from('ai_intent_patterns')
          .select('*')
          .eq('intent_key', intentKey)
          .single()
        
        if (fetchError) {
          console.error('[ai-stats] Error fetching pattern:', fetchError)
          return NextResponse.json({ success: false, error: fetchError.message })
        }
        
        // Update pattern with new phrase/keywords
        const existingPhrases = pattern.example_phrases || []
        const existingKeywords = pattern.keywords || []
        
        const newPhrases = phrase && !existingPhrases.includes(phrase) 
          ? [...existingPhrases, phrase] 
          : existingPhrases
        
        const newKeywords = keywords 
          ? [...new Set([...existingKeywords, ...keywords])]
          : existingKeywords
        
        const { error: updateError } = await supabase
          .from('ai_intent_patterns')
          .update({
            example_phrases: newPhrases,
            keywords: newKeywords,
          })
          .eq('intent_key', intentKey)
        
        if (updateError) {
          console.error('[ai-stats] Error updating pattern:', updateError)
          return NextResponse.json({ success: false, error: updateError.message })
        }
        
        return NextResponse.json({ success: true })
      }
      
      case 'create-intent-pattern': {
        const { intentKey, name, description, keywords, examplePhrases, actionKey, priority } = body
        
        const { data, error } = await supabase
          .from('ai_intent_patterns')
          .insert({
            intent_key: intentKey,
            name,
            description,
            keywords: keywords || [],
            example_phrases: examplePhrases || [],
            action_key: actionKey,
            priority: priority || 0,
            is_active: true,
          })
          .select()
          .single()
        
        if (error) {
          console.error('[ai-stats] Error creating pattern:', error)
          return NextResponse.json({ success: false, error: error.message })
        }
        
        return NextResponse.json({ success: true, pattern: data })
      }
      
      case 'update-intent-pattern': {
        const { patternId, updates } = body
        
        const { error } = await supabase
          .from('ai_intent_patterns')
          .update(updates)
          .eq('id', patternId)
        
        if (error) {
          console.error('[ai-stats] Error updating pattern:', error)
          return NextResponse.json({ success: false, error: error.message })
        }
        
        return NextResponse.json({ success: true })
      }
      
      case 'delete-intent-pattern': {
        const { patternId } = body
        
        const { error } = await supabase
          .from('ai_intent_patterns')
          .delete()
          .eq('id', patternId)
        
        if (error) {
          console.error('[ai-stats] Error deleting pattern:', error)
          return NextResponse.json({ success: false, error: error.message })
        }
        
        return NextResponse.json({ success: true })
      }
      
      default:
        return NextResponse.json({ success: false, error: 'Unknown action' })
    }
  } catch (error) {
    console.error('[ai-stats] POST error:', error)
    return NextResponse.json({ 
      success: false, 
      error: 'Internal server error' 
    }, { status: 500 })
  }
}

// Helper functions

function calculateDashboardStats(interactions: any[]): AIDashboardStats {
  const totalMessages = interactions.length
  const aiResponses = interactions.filter(i => i.ai_draft_answer).length
  const accountantResponses = interactions.filter(i => 
    i.answer_source === 'accountant_manual' || i.answer_source === 'accountant_edited'
  ).length
  const autoSentResponses = interactions.filter(i => i.status === 'auto_sent').length
  const pendingApproval = interactions.filter(i => i.status === 'pending_accountant_approval').length
  const editedByAccountant = interactions.filter(i => 
    i.accountant_feedback === 'edited' || i.answer_source === 'accountant_edited'
  ).length
  
  const confidences = interactions.filter(i => i.confidence != null).map(i => parseFloat(i.confidence))
  const avgConfidence = confidences.length > 0 
    ? confidences.reduce((a, b) => a + b, 0) / confidences.length 
    : 0
  
  // Success = approved + auto_sent confirmed
  const successfulResponses = interactions.filter(i => 
    i.status === 'client_confirmed' || 
    i.accountant_feedback === 'approved' || 
    i.accountant_feedback === 'marked_good'
  ).length
  const evaluatedResponses = interactions.filter(i => 
    i.accountant_feedback || i.client_feedback
  ).length
  const aiSuccessRate = evaluatedResponses > 0 
    ? (successfulResponses / evaluatedResponses) * 100 
    : 0
  
  // Top intent
  const intentCounts: Record<string, number> = {}
  interactions.forEach(i => {
    if (i.detected_intent) {
      intentCounts[i.detected_intent] = (intentCounts[i.detected_intent] || 0) + 1
    }
  })
  const topIntent = Object.entries(intentCounts)
    .sort((a, b) => b[1] - a[1])[0]?.[0] || 'unknown_intent'
  
  const unknownIntentCount = intentCounts['unknown_intent'] || 0
  
  return {
    totalMessages,
    aiResponses,
    accountantResponses,
    autoSentResponses,
    pendingApproval,
    editedByAccountant,
    avgConfidence: Math.round(avgConfidence * 10) / 10,
    aiSuccessRate: Math.round(aiSuccessRate * 10) / 10,
    topIntent,
    unknownIntentCount,
  }
}

function aggregateFrequentQuestions(interactions: any[], limit: number): AIFrequentQuestion[] {
  const questionMap = new Map<string, {
    count: number
    intents: string[]
    confidences: number[]
    autoSent: number
    accountantRequired: number
    edited: number
    lastOccurrence: string
  }>()
  
  interactions.forEach(i => {
    const q = i.customer_message?.toLowerCase().trim()
    if (!q) return
    
    const existing = questionMap.get(q) || {
      count: 0,
      intents: [],
      confidences: [],
      autoSent: 0,
      accountantRequired: 0,
      edited: 0,
      lastOccurrence: i.created_at,
    }
    
    existing.count++
    if (i.detected_intent) existing.intents.push(i.detected_intent)
    if (i.confidence) existing.confidences.push(parseFloat(i.confidence))
    if (i.status === 'auto_sent') existing.autoSent++
    if (i.status === 'pending_accountant_approval') existing.accountantRequired++
    if (i.accountant_feedback === 'edited') existing.edited++
    if (i.created_at > existing.lastOccurrence) existing.lastOccurrence = i.created_at
    
    questionMap.set(q, existing)
  })
  
  return Array.from(questionMap.entries())
    .sort((a, b) => b[1].count - a[1].count)
    .slice(0, limit)
    .map(([question, data]) => ({
      question,
      count: data.count,
      relatedIntent: data.intents[0],
      avgConfidence: data.confidences.length > 0 
        ? Math.round(data.confidences.reduce((a, b) => a + b, 0) / data.confidences.length * 10) / 10
        : 0,
      autoSentCount: data.autoSent,
      accountantRequiredCount: data.accountantRequired,
      editedCount: data.edited,
      lastOccurrence: data.lastOccurrence,
    }))
}

async function updatePhraseStats(
  supabase: any, 
  message: string, 
  intent: string | undefined,
  companyId: string | undefined,
  userId: string | undefined
) {
  // Extract words/phrases from message
  const stopWords = new Set([
    'i', 'że', 'czy', 'mam', 'jest', 'do', 'na', 'w', 'się', 'mi',
    'ale', 'to', 'nie', 'co', 'jak', 'tak', 'jeszcze', 'już', 'tylko',
    'bo', 'z', 'za', 'od', 'po', 'przy', 'bez', 'dla', 'przez', 'o',
  ])
  
  const words = message.toLowerCase()
    .replace(/[^\w\sąćęłńóśźżĄĆĘŁŃÓŚŹŻ]/g, ' ')
    .split(/\s+/)
    .filter(w => w.length > 2 && !stopWords.has(w))
  
  for (const word of words) {
    try {
      // Upsert phrase stat
      const { data: existing } = await supabase
        .from('ai_phrase_stats')
        .select('id, count, related_intents')
        .eq('normalized_phrase', word)
        .single()
      
      if (existing) {
        const relatedIntents = existing.related_intents || []
        if (intent && !relatedIntents.includes(intent)) {
          relatedIntents.push(intent)
        }
        
        await supabase
          .from('ai_phrase_stats')
          .update({
            count: existing.count + 1,
            related_intents: relatedIntents,
            last_used_at: new Date().toISOString(),
          })
          .eq('id', existing.id)
      } else {
        await supabase
          .from('ai_phrase_stats')
          .insert({
            phrase: word,
            normalized_phrase: word,
            count: 1,
            company_count: companyId ? 1 : 0,
            user_count: userId ? 1 : 0,
            related_intents: intent ? [intent] : [],
          })
      }
    } catch (err) {
      // Ignore individual phrase errors
    }
  }
}

async function updateIntentStats(
  supabase: any,
  intent: string,
  confidence: number,
  status: string
) {
  try {
    const { data: pattern } = await supabase
      .from('ai_intent_patterns')
      .select('id, usage_count, avg_confidence')
      .eq('intent_key', intent)
      .single()
    
    if (pattern) {
      const newUsageCount = (pattern.usage_count || 0) + 1
      const newAvgConfidence = pattern.avg_confidence 
        ? ((pattern.avg_confidence * pattern.usage_count) + confidence) / newUsageCount
        : confidence
      
      await supabase
        .from('ai_intent_patterns')
        .update({
          usage_count: newUsageCount,
          avg_confidence: Math.round(newAvgConfidence * 100) / 100,
          last_used_at: new Date().toISOString(),
        })
        .eq('id', pattern.id)
    }
  } catch (err) {
    // Ignore intent stat errors
  }
}

// Mock data functions for when tables don't exist yet

function getMockDashboardStats(): AIDashboardStats {
  return {
    totalMessages: 1247,
    aiResponses: 1089,
    accountantResponses: 158,
    autoSentResponses: 823,
    pendingApproval: 45,
    editedByAccountant: 112,
    avgConfidence: 78.5,
    aiSuccessRate: 87.3,
    topIntent: 'zus_amount_query',
    unknownIntentCount: 34,
    trends: {
      messages: 12.5,
      aiSuccessRate: 3.2,
      avgConfidence: 1.8,
    },
  }
}

function getMockFrequentQuestions(): AIFrequentQuestion[] {
  return [
    { question: 'ile mam zus do zapłaty?', count: 156, relatedIntent: 'zus_amount_query', avgConfidence: 92.3, autoSentCount: 142, accountantRequiredCount: 14, editedCount: 3, lastOccurrence: new Date().toISOString() },
    { question: 'dlaczego taki podatek?', count: 89, relatedIntent: 'tax_obligations_query', avgConfidence: 67.8, autoSentCount: 45, accountantRequiredCount: 44, editedCount: 12, lastOccurrence: new Date().toISOString() },
    { question: 'czy ta faktura może być kosztem?', count: 78, relatedIntent: 'invoice_cost_question', avgConfidence: 58.2, autoSentCount: 23, accountantRequiredCount: 55, editedCount: 18, lastOccurrence: new Date().toISOString() },
    { question: 'ile mam vat?', count: 67, relatedIntent: 'vat_amount_query', avgConfidence: 89.1, autoSentCount: 61, accountantRequiredCount: 6, editedCount: 2, lastOccurrence: new Date().toISOString() },
    { question: 'czy wysłałem wszystkie dokumenty?', count: 54, relatedIntent: 'missing_documents', avgConfidence: 71.4, autoSentCount: 38, accountantRequiredCount: 16, editedCount: 5, lastOccurrence: new Date().toISOString() },
    { question: 'dlaczego leasing tak mało obniża podatek?', count: 43, relatedIntent: 'leasing_cost_question', avgConfidence: 45.6, autoSentCount: 12, accountantRequiredCount: 31, editedCount: 15, lastOccurrence: new Date().toISOString() },
  ]
}

function getMockPhraseStats(): Partial<AIPhraseStats>[] {
  return [
    { phrase: 'ZUS', count: 234, company_count: 45, user_count: 52, related_intents: ['zus_amount_query'], trend: 'stable' },
    { phrase: 'VAT', count: 189, company_count: 42, user_count: 48, related_intents: ['vat_amount_query'], trend: 'rising' },
    { phrase: 'podatek', count: 167, company_count: 51, user_count: 58, related_intents: ['tax_obligations_query', 'pit_amount_query'], trend: 'stable' },
    { phrase: 'faktura', count: 145, company_count: 48, user_count: 55, related_intents: ['document_upload', 'invoice_cost_question'], trend: 'stable' },
    { phrase: 'koszt', count: 123, company_count: 38, user_count: 44, related_intents: ['invoice_cost_question'], trend: 'rising' },
    { phrase: 'leasing', count: 89, company_count: 23, user_count: 25, related_intents: ['leasing_cost_question'], trend: 'stable' },
    { phrase: 'samochód', count: 78, company_count: 28, user_count: 31, related_intents: ['car_expense_question'], trend: 'stable' },
    { phrase: 'dokumenty', count: 67, company_count: 35, user_count: 41, related_intents: ['missing_documents', 'document_upload'], trend: 'falling' },
    { phrase: 'przelew', count: 56, company_count: 29, user_count: 33, related_intents: ['payment_deadline'], trend: 'stable' },
    { phrase: 'termin', count: 45, company_count: 31, user_count: 36, related_intents: ['payment_deadline'], trend: 'rising' },
  ]
}

function getMockIntentPatterns(): Partial<AIIntentPattern>[] {
  return [
    { intent_key: 'zus_amount_query', name: 'Zapytanie o ZUS', priority: 10, is_active: true, usage_count: 234, avg_confidence: 89.5, success_rate: 94.2, wrong_classification_count: 5 },
    { intent_key: 'vat_amount_query', name: 'Zapytanie o VAT', priority: 10, is_active: true, usage_count: 189, avg_confidence: 87.3, success_rate: 92.1, wrong_classification_count: 8 },
    { intent_key: 'tax_obligations_query', name: 'Zapytanie o zobowiązania', priority: 10, is_active: true, usage_count: 167, avg_confidence: 72.4, success_rate: 78.5, wrong_classification_count: 12 },
    { intent_key: 'invoice_cost_question', name: 'Pytanie o koszty faktury', priority: 8, is_active: true, usage_count: 145, avg_confidence: 58.6, success_rate: 65.3, wrong_classification_count: 23 },
    { intent_key: 'missing_documents', name: 'Brakujące dokumenty', priority: 8, is_active: true, usage_count: 123, avg_confidence: 75.2, success_rate: 81.4, wrong_classification_count: 9 },
    { intent_key: 'leasing_cost_question', name: 'Pytanie o leasing', priority: 7, is_active: true, usage_count: 89, avg_confidence: 52.3, success_rate: 58.7, wrong_classification_count: 18 },
    { intent_key: 'unknown_intent', name: 'Nierozpoznana intencja', priority: 0, is_active: true, usage_count: 34, avg_confidence: 0, success_rate: 0, wrong_classification_count: 34 },
  ]
}

function getMockResponsesToImprove(): AIResponseToImprove[] {
  return [
    { id: '1', date: new Date().toISOString(), companyName: 'Firma ABC', customerMessage: 'Dlaczego leasing tak mało obniża podatek?', detectedIntent: 'leasing_cost_question', confidence: 45.6, aiDraftAnswer: 'Leasing obniża podatek zgodnie z amortyzacją...', finalAnswer: 'Poprawiona odpowiedź o leasingu...', status: 'edited_by_accountant', accountantFeedback: 'edited' },
    { id: '2', date: new Date().toISOString(), companyName: 'Firma XYZ', customerMessage: 'Co z moim ubezpieczeniem?', detectedIntent: 'unknown_intent', confidence: 23.4, aiDraftAnswer: undefined, finalAnswer: 'Odpowiedź księgowej...', status: 'rejected_by_accountant', accountantFeedback: 'rejected' },
    { id: '3', date: new Date().toISOString(), companyName: 'Firma 123', customerMessage: 'Czy ChatGPT jest kosztem?', detectedIntent: 'invoice_cost_question', confidence: 38.9, aiDraftAnswer: 'Tak, subskrypcje mogą być kosztem...', finalAnswer: 'Tak, ChatGPT jako narzędzie pracy jest kosztem...', status: 'edited_by_accountant', accountantFeedback: 'edited' },
  ]
}

function getDefaultSettings(): AISettings[] {
  return [
    { id: '1', key: 'ai_auto_reply_confidence_threshold', value: '70', description: 'Minimalna pewność AI do automatycznej odpowiedzi (0-100)', updated_at: new Date().toISOString() },
    { id: '2', key: 'ai_max_response_time_ms', value: '5000', description: 'Maksymalny czas odpowiedzi AI w ms', updated_at: new Date().toISOString() },
    { id: '3', key: 'ai_enable_auto_reply', value: 'true', description: 'Czy AI może odpowiadać automatycznie', updated_at: new Date().toISOString() },
  ]
}

import { apiError } from '@/lib/http/api-errors'
import { APP_LOCALE } from '@/lib/country'
import { NextRequest, NextResponse } from 'next/server'
import { matchIntentFromPatterns, normalizeText, applyHardRules, getAIPatterns } from '@/lib/intent-matcher'
import { getAISettings } from '@/lib/ai-helper'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireSuperAdminUser } from '@/lib/auth/company-access'

/**
 * API endpoint to test AI pattern matching
 * Used by /nimda AI Analytics to test messages against patterns
 */
export async function POST(request: NextRequest) {
  const __u = await requireSuperAdminUser() // wzorce całej platformy – tylko superadmin (przegląd 15.12, F-19)
  if (__u.error) return __u.error
  try {
    const { message } = await request.json()

    if (!message || typeof message !== 'string') {
      return NextResponse.json(
        {
          success: false,
          error: 'Message is required',
        },
        { status: 400 },
      )
    }

    const supabase = createServiceRoleClient()

    // Get AI settings
    const aiSettings = await getAISettings(supabase)

    // Normalize the message
    const normalizedMessage = normalizeText(message)

    // Check hard rules first
    const hardRuleIntent = applyHardRules(normalizedMessage)

    // Get all patterns
    const patterns = await getAIPatterns()

    // Match intent
    const intentResult = await matchIntentFromPatterns(message, patterns)

    // Find the matched pattern details
    const matchedPattern = patterns.find(p => p.intent_key === intentResult.intentKey)

    // Determine if auto-send is allowed
    const wouldAutoSend =
      intentResult.confidence >= aiSettings.confidenceThreshold &&
      aiSettings.enableAutoReply &&
      !intentResult.requiresAccountantApproval

    // Generate sample response based on pattern
    let sampleResponse = ''
    if (matchedPattern?.answer_template) {
      // Basic template replacement for preview
      sampleResponse = matchedPattern.answer_template
        .replace(/\{\{company_name\}\}/g, 'Przykładowa Firma Sp. z o.o.')
        .replace(/\{\{user_name\}\}/g, 'Jan')
        .replace(/\{\{obligations_list\}\}/g, 'ZUS: 1,234.56 грн (termin: 15.06)\nVAT: 2,345.67 грн (termin: 25.06)')
        .replace(/\{\{total_amount\}\}/g, '3,580.23')
        .replace(/\{\{period\}\}/g, new Date().toLocaleDateString(APP_LOCALE, { month: 'long', year: 'numeric' }))
        .replace(/\{\{missing_documents_list\}\}/g, 'Faktura za internet, Paragon za paliwo')
        .replace(/\{\{deadlines_list\}\}/g, 'ZUS do 15.06, VAT do 25.06')
        .replace(/\{\{company_list\}\}/g, '1. Firma A\n2. Firma B')
        .replace(/\{\{[^}]+\}\}/g, '') // Remove any remaining placeholders
    }

    return NextResponse.json({
      success: true,
      result: {
        // Message analysis
        originalMessage: message,
        normalizedMessage,

        // Hard rule check
        hardRuleMatched: hardRuleIntent !== null,
        hardRuleIntent,

        // Intent matching
        intentKey: intentResult.intentKey,
        intentName: matchedPattern?.name || 'Nieznana intencja',
        confidence: intentResult.confidence,
        matchedKeywords: intentResult.matchedKeywords,
        matchedPhrases: intentResult.matchedPhrases,

        // Pattern details
        patternId: matchedPattern?.id,
        actionKey: matchedPattern?.action_key,
        priority: matchedPattern?.priority,
        minConfidence: matchedPattern?.min_confidence,
        answerTemplate: matchedPattern?.answer_template,

        // Decision
        wouldAutoSend,
        wouldEscalateToAccountant:
          intentResult.requiresAccountantApproval || intentResult.confidence < aiSettings.confidenceThreshold,
        confidenceThreshold: aiSettings.confidenceThreshold,
        autoReplyEnabled: aiSettings.enableAutoReply,

        // Sample response
        sampleResponse,

        // Statistics
        patternUsageCount: matchedPattern?.usage_count || 0,
        patternAvgConfidence: matchedPattern?.avg_confidence || 0,
        patternSuccessRate: matchedPattern?.success_rate || 0,
      },
    })
  } catch (error) {
    console.error('[test-pattern] Error:', error)
    return apiError(500, 'server')
  }
}

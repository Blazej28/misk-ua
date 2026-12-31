import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import {
  requireCompanyAccess,
  requireRowCompanyAccess,
  requireStaff,
  requireSuperAdminUser,
} from '@/lib/auth/company-access'

// Default quality scores by feedback type
const DEFAULT_QUALITY_SCORES: Record<string, number> = {
  ok: 100,
  acceptable: 70,
  suggest_better: 60,
  wrong: 0,
  correction_sent: 20,
}

/**
 * Tabele ai_answer_feedback i ai_response_templates nigdy nie powstały w bazie (brak migracji),
 * więc każde wywołanie kończyło się błędem 42P01. Do decyzji (migracja z RLS albo usunięcie panelu oceny)
 * trasa odpowiada jasnym 503 zamiast próbować zapisu.
 */
const FEEDBACK_TABLES_READY = false
const feedbackOff = () => NextResponse.json({ error: 'Ocena odpowiedzi AI jest chwilowo niedostępna' }, { status: 503 })

// POST - Submit AI answer feedback
export async function POST(request: NextRequest) {
  const __u = await requireStaff()
  if (__u.error) return __u.error
  const __b = await request
    .clone()
    .json()
    .catch(() => ({}))
  if (__b?.companyId) {
    const __g = await requireCompanyAccess(__b.companyId, { write: true })
    if (__g.error) return __g.error
  } else if (__u.user.role !== 'super_admin') {
    // Ocena bez firmy zmieniałaby wspólne wzorce odpowiedzi – tylko superadmin
    return apiError(400, 'company_missing')
  }
  if (__b?.aiInteractionId) {
    const __i = await requireRowCompanyAccess('ai_interactions', String(__b.aiInteractionId), { write: true })
    if (__i.error) return __i.error
    if (__b.companyId && __i.companyId !== __b.companyId) return apiError(403, 'forbidden')
  }
  // Wiadomość WhatsApp musi być z firmy, do której osoba ma dostęp (przegląd 15.12, F-12)
  if (__b?.messageId) {
    const __m = await requireRowCompanyAccess('whatsapp_messages', String(__b.messageId), { write: true })
    if (__m.error) return __m.error
    if (__b.companyId && __m.companyId !== __b.companyId) return apiError(403, 'forbidden')
  }
  if (!FEEDBACK_TABLES_READY) return feedbackOff()
  const supabase = createServiceRoleClient()

  try {
    const body = await request.json()

    const {
      companyId,
      conversationId,
      messageId,
      aiInteractionId,
      originalCustomerMessage,
      aiAnswer,
      correctedAnswer,
      feedbackType,
      qualityScore,
      shouldLearn = true,
      shouldSendCorrection = false,
      feedbackNote,
      intentKey,
      detectedIntent,
      aiConfidence,
    } = body
    // Oceniającą jest zawsze zalogowana osoba, nie id z przeglądarki
    const accountantId = __u.user.id

    // Validate required fields
    if (!aiAnswer) {
      return NextResponse.json({ error: 'Brak odpowiedzi AI do oceny' }, { status: 400 })
    }
    if (!feedbackType) {
      return NextResponse.json({ error: 'Brak typu oceny' }, { status: 400 })
    }
    if (!accountantId) {
      return NextResponse.json({ error: 'Brak identyfikatora księgowej' }, { status: 400 })
    }
    if (!['ok', 'acceptable', 'suggest_better', 'wrong', 'correction_sent'].includes(feedbackType)) {
      return NextResponse.json({ error: 'Nieprawidłowy typ oceny' }, { status: 400 })
    }

    // Require correctedAnswer for suggest_better
    if (feedbackType === 'suggest_better' && !correctedAnswer) {
      return NextResponse.json(
        { error: 'Zasugeruj lepszą odpowiedź wymaga podania poprawionej wersji' },
        { status: 400 },
      )
    }

    // Calculate quality score
    const finalQualityScore = qualityScore ?? DEFAULT_QUALITY_SCORES[feedbackType] ?? 50

    // Insert feedback record
    const { data: feedback, error: feedbackError } = await supabase
      .from('ai_answer_feedback')
      .insert({
        company_id: companyId || null,
        conversation_id: conversationId || null,
        message_id: messageId || null,
        ai_interaction_id: aiInteractionId || null,
        original_customer_message: originalCustomerMessage || null,
        ai_answer: aiAnswer,
        corrected_answer: correctedAnswer || null,
        feedback_type: feedbackType,
        quality_score: finalQualityScore,
        should_learn: shouldLearn,
        should_send_correction: shouldSendCorrection,
        correction_sent: false,
        intent_key: intentKey || null,
        detected_intent: detectedIntent || null,
        ai_confidence: aiConfidence || null,
        accountant_id: accountantId,
        feedback_note: feedbackNote || null,
      })
      .select()
      .single()

    if (feedbackError) {
      console.error('[ai-feedback] Error saving feedback:', feedbackError)
      return NextResponse.json({ error: 'Nie udało się zapisać oceny' }, { status: 500 })
    }

    // Update whatsapp_messages with feedback reference
    if (messageId) {
      await supabase
        .from('whatsapp_messages')
        .update({
          ai_feedback_id: feedback.id,
          ai_response_reviewed: true,
        })
        .eq('id', messageId)
    }

    // Learning logic - update or create templates
    if (shouldLearn) {
      await updateTemplatesFromFeedback(supabase, {
        feedbackType,
        aiAnswer,
        correctedAnswer,
        intentKey,
        companyId,
        accountantId,
        feedbackId: feedback.id,
        aiInteractionId,
        qualityScore: finalQualityScore,
      })
    }

    // Globalne statystyki wzorców intencji zmienia tylko ocena superadmina (przegląd 15.12, F-12)
    if ((intentKey || detectedIntent) && __u.user.role === 'super_admin') {
      await updateIntentPatternStats(supabase, {
        intentKey: intentKey || detectedIntent,
        feedbackType,
        aiConfidence,
      })
    }

    // Handle correction sending
    let correctionResult = null
    if (shouldSendCorrection && correctedAnswer && conversationId) {
      correctionResult = await sendCorrection(supabase, {
        conversationId,
        correctedAnswer,
        feedbackId: feedback.id,
        companyId,
      })

      // Update feedback record with correction info
      if (correctionResult?.success) {
        await supabase
          .from('ai_answer_feedback')
          .update({
            correction_sent: true,
            correction_message_id: correctionResult.messageId,
            feedback_type: 'correction_sent',
          })
          .eq('id', feedback.id)
      }
    }

    return NextResponse.json({
      success: true,
      feedback,
      correctionResult,
      message: getSuccessMessage(feedbackType, shouldSendCorrection && correctionResult?.success),
    })
  } catch (error) {
    console.error('[ai-feedback] Error:', error)
    return NextResponse.json({ error: 'Wystąpił błąd podczas zapisywania oceny' }, { status: 500 })
  }
}

// GET - Fetch feedback statistics or list
export async function GET(request: NextRequest) {
  {
    const __cid = new URL(request.url).searchParams.get('companyId')
    const __g = __cid ? await requireCompanyAccess(__cid) : await requireSuperAdminUser()
    if (__g.error) return __g.error
  }
  if (!FEEDBACK_TABLES_READY) return feedbackOff()
  const supabase = createServiceRoleClient()
  const { searchParams } = new URL(request.url)

  const companyId = searchParams.get('companyId')
  const intentKey = searchParams.get('intentKey')
  const feedbackType = searchParams.get('feedbackType')
  const limit = parseInt(searchParams.get('limit') || '50')
  const stats = searchParams.get('stats') === 'true'

  try {
    if (stats) {
      // Return aggregated statistics
      let query = supabase.from('ai_answer_feedback').select('feedback_type, quality_score, intent_key')

      if (companyId) {
        query = query.eq('company_id', companyId)
      }

      const { data, error } = await query

      if (error) throw error

      // Calculate stats
      const totalCount = data?.length || 0
      const byType: Record<string, number> = {}
      let totalQuality = 0

      data?.forEach(item => {
        byType[item.feedback_type] = (byType[item.feedback_type] || 0) + 1
        totalQuality += item.quality_score || 0
      })

      const avgQuality = totalCount > 0 ? Math.round(totalQuality / totalCount) : 0
      const okRate = totalCount > 0 ? Math.round(((byType['ok'] || 0) / totalCount) * 100) : 0

      return NextResponse.json({
        totalCount,
        byType,
        avgQuality,
        okRate,
        acceptableRate: totalCount > 0 ? Math.round(((byType['acceptable'] || 0) / totalCount) * 100) : 0,
        wrongRate: totalCount > 0 ? Math.round(((byType['wrong'] || 0) / totalCount) * 100) : 0,
      })
    }

    // Return list of feedback
    let query = supabase.from('ai_answer_feedback').select('*').order('created_at', { ascending: false }).limit(limit)

    if (companyId) {
      query = query.eq('company_id', companyId)
    }
    if (intentKey) {
      query = query.eq('intent_key', intentKey)
    }
    if (feedbackType) {
      query = query.eq('feedback_type', feedbackType)
    }

    const { data, error } = await query

    if (error) throw error

    return NextResponse.json({ feedback: data })
  } catch (error) {
    console.error('[ai-feedback] GET error:', error)
    return NextResponse.json({ error: 'Nie udało się pobrać danych' }, { status: 500 })
  }
}

// Helper: Update or create templates from feedback
async function updateTemplatesFromFeedback(
  supabase: ReturnType<typeof createServiceRoleClient>,
  params: {
    feedbackType: string
    aiAnswer: string
    correctedAnswer?: string
    intentKey?: string
    companyId?: string
    accountantId: string
    feedbackId: string
    aiInteractionId?: string
    qualityScore: number
  },
) {
  const {
    feedbackType,
    aiAnswer,
    correctedAnswer,
    intentKey,
    companyId,
    accountantId,
    feedbackId,
    aiInteractionId,
    qualityScore,
  } = params

  const effectiveIntentKey = intentKey || 'unknown'

  // Find existing template for this intent and answer
  // Tylko wzorce tej firmy (bez firmy: wspólne – wyłącznie superadmin),
  let templateQuery = supabase
    .from('ai_response_templates')
    .select('*')
    .eq('intent_key', effectiveIntentKey)
    .eq('template_text', aiAnswer)
  templateQuery = companyId ? templateQuery.eq('company_id', companyId) : templateQuery.is('company_id', null)
  const { data: existingTemplate } = await templateQuery.maybeSingle()

  if (existingTemplate) {
    // Update existing template stats
    const updates: Record<string, unknown> = {
      usage_count: (existingTemplate.usage_count || 0) + 1,
      updated_at: new Date().toISOString(),
    }

    // Update type-specific counters
    switch (feedbackType) {
      case 'ok':
        updates.ok_count = (existingTemplate.ok_count || 0) + 1
        break
      case 'acceptable':
        updates.acceptable_count = (existingTemplate.acceptable_count || 0) + 1
        break
      case 'wrong':
        updates.wrong_count = (existingTemplate.wrong_count || 0) + 1
        break
      case 'correction_sent':
        updates.correction_sent_count = (existingTemplate.correction_sent_count || 0) + 1
        break
    }

    // Recalculate success rate
    const newUsageCount = (updates.usage_count as number) || 1
    const newOkCount = (updates.ok_count as number) || existingTemplate.ok_count || 0
    const newAcceptableCount = (updates.acceptable_count as number) || existingTemplate.acceptable_count || 0
    const newWrongCount = (updates.wrong_count as number) || existingTemplate.wrong_count || 0

    const successRate = Math.max(
      0,
      Math.min(100, (newOkCount * 100 + newAcceptableCount * 70 - newWrongCount * 50) / Math.max(1, newUsageCount)),
    )
    updates.success_rate = successRate

    // Update average quality score
    const totalQuality =
      (existingTemplate.average_quality_score || 0) * (existingTemplate.usage_count || 0) + qualityScore
    updates.average_quality_score = totalQuality / newUsageCount

    await supabase.from('ai_response_templates').update(updates).eq('id', existingTemplate.id)
  } else if (feedbackType === 'ok' || feedbackType === 'acceptable') {
    // Create new template from good/acceptable answer
    await supabase.from('ai_response_templates').insert({
      intent_key: effectiveIntentKey,
      company_id: companyId || null,
      template_text: aiAnswer,
      source_feedback_id: feedbackId,
      source_interaction_id: aiInteractionId || null,
      usage_count: 1,
      ok_count: feedbackType === 'ok' ? 1 : 0,
      acceptable_count: feedbackType === 'acceptable' ? 1 : 0,
      success_rate: feedbackType === 'ok' ? 100 : 70,
      average_quality_score: qualityScore,
      is_active: true,
      is_global: false,
      created_by_accountant_id: accountantId,
    })
  }

  // Create better template from corrected answer
  if (
    correctedAnswer &&
    (feedbackType === 'suggest_better' || feedbackType === 'wrong' || feedbackType === 'correction_sent')
  ) {
    // Check if template with this text already exists
    let correctedQuery = supabase
      .from('ai_response_templates')
      .select('id')
      .eq('intent_key', effectiveIntentKey)
      .eq('template_text', correctedAnswer)
    correctedQuery = companyId ? correctedQuery.eq('company_id', companyId) : correctedQuery.is('company_id', null)
    const { data: existingCorrected } = await correctedQuery.maybeSingle()

    if (!existingCorrected) {
      await supabase.from('ai_response_templates').insert({
        intent_key: effectiveIntentKey,
        company_id: companyId || null,
        template_text: correctedAnswer,
        source_feedback_id: feedbackId,
        source_interaction_id: aiInteractionId || null,
        usage_count: 0,
        ok_count: 0,
        acceptable_count: 0,
        success_rate: 80, // Start with good score since it's a correction
        average_quality_score: 80,
        is_active: true,
        is_global: false,
        created_by_accountant_id: accountantId,
      })
    }
  }
}

// Helper: Update intent pattern statistics
async function updateIntentPatternStats(
  supabase: ReturnType<typeof createServiceRoleClient>,
  params: {
    intentKey: string
    feedbackType: string
    aiConfidence?: number
  },
) {
  const { intentKey, feedbackType, aiConfidence } = params

  // Try to find the pattern
  const { data: pattern } = await supabase
    .from('ai_intent_patterns')
    .select('*')
    .eq('intent_key', intentKey)
    .maybeSingle()

  if (pattern) {
    const updates: Record<string, unknown> = {
      usage_count: (pattern.usage_count || 0) + 1,
      updated_at: new Date().toISOString(),
    }

    if (feedbackType === 'wrong') {
      updates.wrong_classification_count = (pattern.wrong_classification_count || 0) + 1
    }

    // Update avg confidence if provided
    if (aiConfidence !== undefined && aiConfidence !== null) {
      const currentAvg = pattern.avg_confidence || 0
      const currentCount = pattern.usage_count || 0
      updates.avg_confidence = (currentAvg * currentCount + aiConfidence) / (currentCount + 1)
    }

    // Recalculate success rate
    const wrongCount = (updates.wrong_classification_count as number) || pattern.wrong_classification_count || 0
    const usageCount = (updates.usage_count as number) || 1
    updates.success_rate = Math.max(0, 100 - (wrongCount / usageCount) * 100)

    await supabase.from('ai_intent_patterns').update(updates).eq('id', pattern.id)
  }
}

// Helper: Send correction to customer
async function sendCorrection(
  supabase: ReturnType<typeof createServiceRoleClient>,
  params: {
    conversationId: string
    correctedAnswer: string
    feedbackId: string
    companyId?: string
  },
): Promise<{ success: boolean; messageId?: string; error?: string }> {
  const { conversationId, correctedAnswer, feedbackId, companyId } = params

  try {
    // Get phone number from conversation (format: whatsapp:+48...)
    const phoneNumber = conversationId.replace('whatsapp:', '')

    // Use existing WhatsApp send API
    const response = await fetch(`${process.env.NEXT_PUBLIC_APP_URL || ''}/api/whatsapp/send`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        to: phoneNumber,
        body: correctedAnswer,
        companyId,
        isCorrection: true,
        originalFeedbackId: feedbackId,
      }),
    })

    if (!response.ok) {
      const errorData = await response.json()
      console.error('[ai-feedback] Failed to send correction:', errorData)
      return { success: false, error: errorData.error || 'Nie udało się wysłać sprostowania' }
    }

    const result = await response.json()

    return { success: true, messageId: result.messageId }
  } catch (error) {
    console.error('[ai-feedback] Error sending correction:', error)
    return { success: false, error: 'Błąd podczas wysyłania sprostowania' }
  }
}

// Helper: Get success message based on feedback type
function getSuccessMessage(feedbackType: string, correctionSent: boolean): string {
  if (correctionSent) {
    return 'Sprostowanie wysłane do klienta'
  }

  switch (feedbackType) {
    case 'ok':
      return 'Oznaczono jako poprawną'
    case 'acceptable':
      return 'Oznaczono jako częściowo poprawną'
    case 'suggest_better':
      return 'Poprawka zapisana na przyszłość'
    case 'wrong':
      return 'Oznaczono jako błędną, zapisano do nauki'
    case 'correction_sent':
      return 'Sprostowanie zostało wysłane'
    default:
      return 'Ocena odpowiedzi AI została zapisana'
  }
}

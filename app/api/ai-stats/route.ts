import { noteSuperAdminReads } from '@/lib/auth/superadmin-audit'
import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { allRows } from '@/lib/supabase/fetch-all'
import { createServiceRoleClient } from '@/lib/supabase/server'
import type { AISettings } from '@/lib/types'
import { jsonError, requireSuperAdminUser } from '@/lib/auth/company-access'
import { getAIPatterns, matchIntentFromPatterns } from '@/lib/intent-matcher'
import {
  intentUsage,
  miskaDashboardStats,
  miskaFrequentQuestions,
  miskaPhraseStats,
  rangeStart,
  toResponseToImprove,
  type IntentHit,
  type MiskaRow,
} from '@/lib/si-msk/analytics'
import { safeErrorText } from '@/lib/security/safe-error'

export const dynamic = 'force-dynamic'

function clampInt(v: string | null, def: number, min: number, max: number) {
  const n = parseInt(v || '', 10)
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : def
}

const userReported = (r: MiskaRow) => (r.rating === -1 || !!r.comment ? 1 : 0)

/**
 * Rozmowy z MiSKą (ai_assistant_answers) z wybranego okresu + intencja każdego pytania
 * dopasowana wzorcami z ai_intent_patterns. Filtry: dateRange, companyId.
 */
async function loadMiska(
  supabase: ReturnType<typeof createServiceRoleClient>,
  sp: URLSearchParams,
): Promise<{ rows: MiskaRow[]; intents: Map<string, IntentHit> } | { error: NextResponse }> {
  let q = supabase
    .from('ai_assistant_answers')
    .select(
      'id, company_id, user_id, role, question, answer, flagged, flag_reason, flag_detail, rating, comment, reviewed_at, created_at, companies:company_id (name), users:user_id (name, email)',
    )
    .gte('created_at', rangeStart(sp.get('dateRange')).toISOString())
    .order('created_at', { ascending: false })
  const companyId = sp.get('companyId')
  if (companyId) q = q.eq('company_id', companyId)
  const { data, error } = await allRows(q)
  if (error) {
    console.error('[ai-stats] MiSKa answers:', error.code)
    if (error.code === 'PGRST205' || error.code === '42P01')
      return { error: jsonError(503, 'Brak tabeli rozmów MiSKi (migracja 036)') }
    return { error: apiError(500, 'database') }
  }
  const rows = (data ?? []) as unknown as MiskaRow[]
  const patterns = await getAIPatterns()
  const intents = new Map<string, IntentHit>()
  for (const r of rows) {
    const m = await matchIntentFromPatterns(r.question, patterns, { quiet: true })
    intents.set(r.id, { intentKey: m.intentKey, confidence: m.confidence })
  }
  return { rows, intents }
}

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
        const m = await loadMiska(supabase, searchParams)
        if ('error' in m) return m.error
        return NextResponse.json({
          success: true,
          stats: miskaDashboardStats(m.rows, m.intents),
          isMock: false,
          source: 'miska',
        })
      }

      case 'frequent-questions': {
        const m = await loadMiska(supabase, searchParams)
        if ('error' in m) return m.error
        await noteSuperAdminReads(
          __u.user,
          m.rows.map(r => r.company_id),
          'miska',
        )
        const limit = clampInt(searchParams.get('limit'), 20, 1, 200)
        return NextResponse.json({
          success: true,
          questions: miskaFrequentQuestions(m.rows, m.intents, limit),
          isMock: false,
        })
      }

      case 'phrase-stats': {
        const m = await loadMiska(supabase, searchParams)
        if ('error' in m) return m.error
        await noteSuperAdminReads(
          __u.user,
          m.rows.map(r => r.company_id),
          'miska',
        )
        const limit = clampInt(searchParams.get('limit'), 50, 1, 200)
        return NextResponse.json({ success: true, phrases: miskaPhraseStats(m.rows, m.intents, limit), isMock: false })
      }

      case 'intent-patterns': {
        const { data: patterns, error } = await supabase
          .from('ai_intent_patterns')
          .select('*')
          .order('priority', { ascending: false })
        if (error) {
          console.error('[ai-stats] Error fetching intent patterns:', error.code)
          return NextResponse.json({ success: true, patterns: [], isMock: false })
        }
        // liczniki użyć liczone z prawdziwych pytań do MiSKi w wybranym okresie
        const m = await loadMiska(supabase, searchParams)
        const usage = 'error' in m ? {} : intentUsage(m.rows, m.intents)
        const merged = (patterns || []).map(p => ({
          ...p,
          usage_count: usage[p.intent_key]?.usage_count ?? 0,
          avg_confidence: usage[p.intent_key]?.avg_confidence ?? 0,
          success_rate: usage[p.intent_key]?.success_rate ?? 0,
          wrong_classification_count: usage[p.intent_key]?.wrong_classification_count ?? 0,
        }))
        merged.sort((a, b) => (b.usage_count || 0) - (a.usage_count || 0) || (b.priority || 0) - (a.priority || 0))
        return NextResponse.json({ success: true, patterns: merged, isMock: false })
      }

      case 'responses-to-improve': {
        // zgłoszenia z czatu MiSKi: łapka w dół, komentarz użytkownika, automatyczne flagi; domyślnie nie sprawdzone
        const m = await loadMiska(supabase, searchParams)
        if ('error' in m) return m.error
        const limit = clampInt(searchParams.get('limit'), 50, 1, 500)
        const showReviewed = searchParams.get('reviewed') === '1'
        await noteSuperAdminReads(
          __u.user,
          m.rows.map(r => r.company_id),
          'miska',
        )
        const responses = m.rows
          .filter(r => (r.flagged || r.rating === -1 || !!r.comment) && (showReviewed || !r.reviewed_at))
          // najpierw zgłoszenia użytkowników (łapka w dół / komentarz), potem automatyczne
          .sort((a, b) => userReported(b) - userReported(a) || (b.created_at > a.created_at ? 1 : -1))
          .slice(0, limit)
          .map(r => toResponseToImprove(r, m.intents.get(r.id)))
        return NextResponse.json({ success: true, responses, isMock: false })
      }

      case 'conversations': {
        // kto, w jakiej firmie, o co pytał i co dostał – najnowsze na górze
        const m = await loadMiska(supabase, searchParams)
        if ('error' in m) return m.error
        const limit = clampInt(searchParams.get('limit'), 200, 1, 1000)
        const text = searchParams.get('q')?.trim().toLowerCase()
        const rows = text
          ? m.rows.filter(r =>
              [r.question, r.answer, r.comment, r.companies?.name, r.users?.name, r.users?.email].some(v =>
                v?.toLowerCase().includes(text),
              ),
            )
          : m.rows
        await noteSuperAdminReads(
          __u.user,
          rows.slice(0, limit).map(r => r.company_id),
          'miska',
        )
        const conversations = rows.slice(0, limit).map(r => toResponseToImprove(r, m.intents.get(r.id)))
        return NextResponse.json({ success: true, conversations, total: rows.length })
      }

      case 'settings': {
        const { data: settings, error } = await supabase.from('ai_settings').select('*')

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
        return NextResponse.json(
          {
            success: false,
            error: 'Unknown type parameter',
          },
          { status: 400 },
        )
    }
  } catch (error) {
    console.error('[ai-stats] GET error:', error)
    return apiError(500, 'server')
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
      case 'mark-reviewed': {
        // zgłoszenie z czatu MiSKi sprawdzone (albo przywrócone do „Do poprawy”)
        const id = typeof body.id === 'string' ? body.id : ''
        if (!/^[0-9a-f-]{36}$/.test(id)) return apiError(400, 'missing_id')
        const { error } = await supabase
          .from('ai_assistant_answers')
          .update({ reviewed_at: body.reviewed === false ? null : new Date().toISOString() })
          .eq('id', id)
        if (error) return apiError(500, 'save_failed')
        return NextResponse.json({ success: true })
      }

      case 'update-setting': {
        const { key, value } = body

        if (!key) {
          return NextResponse.json({ success: false, error: 'Key is required' })
        }

        const { error } = await supabase.from('ai_settings').upsert(
          {
            key,
            value: String(value),
            updated_at: new Date().toISOString(),
          },
          { onConflict: 'key' },
        )

        if (error) {
          console.error('[ai-stats] Error updating setting:', error)
          return NextResponse.json({ success: false, error: safeErrorText(error?.message) })
        }

        return NextResponse.json({ success: true })
      }

      case 'record-interaction': {
        const {
          companyId,
          customerUserId,
          accountantUserId,
          conversationId,
          messageId,
          customerMessage,
          detectedIntent,
          confidence,
          aiDraftAnswer,
          finalAnswerSent,
          answerSource,
          status,
          accountantFeedback,
          clientFeedback,
          responseTimeMs,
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
          return NextResponse.json({ success: false, error: safeErrorText(error?.message) })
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
        const {
          interactionId,
          status,
          accountantFeedback,
          accountantFeedbackNote,
          clientFeedback,
          finalAnswerSent,
          answerSource,
          accountantUserId,
        } = body

        const updateData: Record<string, unknown> = { status }
        if (accountantFeedback) updateData.accountant_feedback = accountantFeedback
        if (accountantFeedbackNote) updateData.accountant_feedback_note = accountantFeedbackNote
        if (clientFeedback) updateData.client_feedback = clientFeedback
        if (finalAnswerSent) updateData.final_answer_sent = finalAnswerSent
        if (answerSource) updateData.answer_source = answerSource
        if (accountantUserId) updateData.accountant_user_id = accountantUserId

        const { error } = await supabase.from('ai_interactions').update(updateData).eq('id', interactionId)

        if (error) {
          console.error('[ai-stats] Error updating interaction:', error)
          return NextResponse.json({ success: false, error: safeErrorText(error?.message) })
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
          return NextResponse.json({ success: false, error: safeErrorText(fetchError?.message) })
        }

        // Update pattern with new phrase/keywords
        const existingPhrases = pattern.example_phrases || []
        const existingKeywords = pattern.keywords || []

        const newPhrases = phrase && !existingPhrases.includes(phrase) ? [...existingPhrases, phrase] : existingPhrases

        const newKeywords = keywords ? [...new Set([...existingKeywords, ...keywords])] : existingKeywords

        const { error: updateError } = await supabase
          .from('ai_intent_patterns')
          .update({
            example_phrases: newPhrases,
            keywords: newKeywords,
          })
          .eq('intent_key', intentKey)

        if (updateError) {
          console.error('[ai-stats] Error updating pattern:', updateError)
          return NextResponse.json({ success: false, error: safeErrorText(updateError?.message) })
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
          return NextResponse.json({ success: false, error: safeErrorText(error?.message) })
        }

        return NextResponse.json({ success: true, pattern: data })
      }

      case 'update-intent-pattern': {
        const { patternId, updates } = body

        const { error } = await supabase.from('ai_intent_patterns').update(updates).eq('id', patternId)

        if (error) {
          console.error('[ai-stats] Error updating pattern:', error)
          return NextResponse.json({ success: false, error: safeErrorText(error?.message) })
        }

        return NextResponse.json({ success: true })
      }

      case 'delete-intent-pattern': {
        const { patternId } = body

        const { error } = await supabase.from('ai_intent_patterns').delete().eq('id', patternId)

        if (error) {
          console.error('[ai-stats] Error deleting pattern:', error)
          return NextResponse.json({ success: false, error: safeErrorText(error?.message) })
        }

        return NextResponse.json({ success: true })
      }

      default:
        return NextResponse.json({ success: false, error: 'Unknown action' })
    }
  } catch (error) {
    console.error('[ai-stats] POST error:', error)
    return apiError(500, 'server')
  }
}

// Helper functions

async function updatePhraseStats(
  supabase: any,
  message: string,
  intent: string | undefined,
  companyId: string | undefined,
  userId: string | undefined,
) {
  // Extract words/phrases from message
  const stopWords = new Set([
    'i',
    'że',
    'czy',
    'mam',
    'jest',
    'do',
    'na',
    'w',
    'się',
    'mi',
    'ale',
    'to',
    'nie',
    'co',
    'jak',
    'tak',
    'jeszcze',
    'już',
    'tylko',
    'bo',
    'z',
    'za',
    'od',
    'po',
    'przy',
    'bez',
    'dla',
    'przez',
    'o',
  ])

  const words = message
    .toLowerCase()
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
        await supabase.from('ai_phrase_stats').insert({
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

async function updateIntentStats(supabase: any, intent: string, confidence: number, status: string) {
  try {
    const { data: pattern } = await supabase
      .from('ai_intent_patterns')
      .select('id, usage_count, avg_confidence')
      .eq('intent_key', intent)
      .single()

    if (pattern) {
      const newUsageCount = (pattern.usage_count || 0) + 1
      const newAvgConfidence = pattern.avg_confidence
        ? (pattern.avg_confidence * pattern.usage_count + confidence) / newUsageCount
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

function getDefaultSettings(): AISettings[] {
  return [
    {
      id: '1',
      key: 'ai_auto_reply_confidence_threshold',
      value: '70',
      description: 'Minimalna pewność AI do automatycznej odpowiedzi (0-100)',
      updated_at: new Date().toISOString(),
    },
    {
      id: '2',
      key: 'ai_max_response_time_ms',
      value: '5000',
      description: 'Maksymalny czas odpowiedzi AI w ms',
      updated_at: new Date().toISOString(),
    },
    {
      id: '3',
      key: 'ai_enable_auto_reply',
      value: 'true',
      description: 'Czy AI może odpowiadać automatycznie',
      updated_at: new Date().toISOString(),
    },
  ]
}

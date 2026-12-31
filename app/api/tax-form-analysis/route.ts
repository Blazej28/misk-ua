import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { generateTextTracked } from '@/lib/ai/tracked'
import { AiBudgetExceededError } from '@/lib/ai/budget'
import { keyRateLimited } from '@/lib/security/ip-rate-limit'
import { requireCompanyAccess } from '@/lib/auth/company-access'
import { analyzeCompanyTaxForm } from '@/lib/tax-form-review/analyze'
import { TAX_FORM_AI_SYSTEM as SYSTEM, taxFormAiPrompt as buildPrompt } from '@/lib/tax-form-review/prompt'
import { AI_MODELS } from '@/lib/ai/models'

/** Analizy AI formy opodatkowania na osobę na godzinę. */
const AI_PER_HOUR = 20
class PersonLimitError extends Error {}

export const dynamic = 'force-dynamic'
export const maxDuration = 60

const MODEL = process.env.TAX_ADVISOR_MODEL || AI_MODELS.expert

const num = (v: unknown): number | null => {
  if (v === null || v === undefined || v === '') return null
  const n = Number(v)
  return Number.isFinite(n) ? n : null
}

/**
 * POST /api/tax-form-analysis { companyId, revenue?, costs?, social?, ryczaltRate?, ipBoxShare?, notes?, withAi? }
 * Porównanie form opodatkowania dla firmy: dane z ostatnich 12 pełnych miesięcy (księga z faktur i dokumentów),
 * które księgowa może poprawić (np. prognoza na przyszły rok), i opcjonalnie komentarz AI.
 */
export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => ({}))
  const companyId = typeof body.companyId === 'string' ? body.companyId : null
  const g = await requireCompanyAccess(companyId, { permission: 'finance', write: false })
  if (g.error) return g.error

  const analysis = await analyzeCompanyTaxForm(companyId!, {
    revenue: num(body.revenue),
    costs: num(body.costs),
    social: num(body.social),
    ryczaltRate: num(body.ryczaltRate),
    ipBoxShare: num(body.ipBoxShare),
  })
  if (!analysis) return apiError(404, 'company_not_found')
  const { raw: company, result, ...meta } = analysis

  let ai: string | null = null
  let aiError: string | null = null
  if (body.withAi === true) {
    try {
      const notes = typeof body.notes === 'string' ? body.notes.slice(0, 2000) : ''
      // Limit na osobę (obok dziennego budżetu AI firmy w generateTextTracked)
      if (await keyRateLimited('tax-form-ai', g.access.user.id, AI_PER_HOUR, 3_600_000)) throw new PersonLimitError()
      const { text } = await generateTextTracked(
        { source: 'tax_form_analysis', companyId, userId: g.access.user.id },
        {
          model: MODEL,
          abortSignal: AbortSignal.timeout(50_000),
          maxOutputTokens: 1500,
          system: SYSTEM,
          prompt: buildPrompt(company, result, meta, notes),
        },
      )
      ai = text.trim()
    } catch (e) {
      if (e instanceof PersonLimitError) aiError = 'Limit analiz AI na godzinę. Spróbuj za godzinę.'
      else if (e instanceof AiBudgetExceededError) aiError = e.message
      else {
        console.error('[tax-form-analysis] AI error', e instanceof Error ? e.message : e)
        aiError = 'Nie udało się przygotować analizy AI. Spróbuj ponownie za chwilę.'
      }
    }
  }

  return NextResponse.json({ ...meta, result, ai, aiError }, { headers: { 'Cache-Control': 'no-store' } })
}

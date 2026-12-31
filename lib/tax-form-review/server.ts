import { createServiceRoleClient } from '@/lib/supabase/server'
import { isMissingTable } from '@/lib/db-missing'
import { analyzeCompanyTaxForm, type AnalysisOverrides, type CompanyAnalysis } from './analyze'
import {
  OPEN_STATUSES,
  buildReview,
  inheritStatus,
  type ReviewDraft,
  type ReviewRow,
  type ReviewSource,
  type ReviewStatus,
} from './core'

export type { ReviewRow }

const TABLE = 'tax_form_reviews'
export const REVIEW_COLS =
  'id, company_id, created_by, created_at, source, year, current_form, current_ryczalt_rate, recommended_form, recommended_label, verdict, current_total, best_total, savings, revenue, costs, months_with_data, options, ai_text, status, status_note, status_by, status_at, changed_to, changed_at, outcome'

export class ReviewsNotReady extends Error {
  constructor() {
    super('Historia przeglądu form opodatkowania będzie dostępna po migracji 421.')
  }
}

/** Zapis sprawdzenia w historii. Wcześniejsze otwarte rekomendacje tej firmy stają się „nieaktualne”. */
export async function saveReview(opts: {
  companyId: string
  userId: string | null
  source: ReviewSource
  draft: ReviewDraft
  aiText?: string | null
}): Promise<ReviewRow> {
  const db = createServiceRoleClient()
  const prev = await db
    .from(TABLE)
    .select('id, recommended_form, status, status_note')
    .eq('company_id', opts.companyId)
    .in('status', OPEN_STATUSES)
  if (prev.error) {
    if (isMissingTable(prev.error)) throw new ReviewsNotReady()
    throw new Error(prev.error.message)
  }
  const previous = (prev.data ?? []) as {
    id: string
    recommended_form: string | null
    status: ReviewStatus
    status_note: string | null
  }[]
  const inherited = inheritStatus(previous, opts.draft)
  const { data, error } = await db
    .from(TABLE)
    .insert({
      company_id: opts.companyId,
      created_by: opts.userId,
      source: opts.source,
      ...opts.draft,
      options: opts.draft.options,
      ai_text: opts.aiText ? opts.aiText.slice(0, 8000) : null,
      status: inherited.status,
      status_note: inherited.status_note,
    })
    .select(REVIEW_COLS)
    .single()
  if (error) throw new Error(error.message)
  if (previous.length) {
    await db
      .from(TABLE)
      .update({ status: 'nieaktualna' })
      .in(
        'id',
        previous.map(p => p.id),
      )
  }
  return data as ReviewRow
}

/** Policz i zapisz sprawdzenie firmy. null = firmy nie ma. */
export async function runAndSaveReview(opts: {
  companyId: string
  userId: string | null
  source: ReviewSource
  overrides?: AnalysisOverrides
  aiText?: string | null
}): Promise<{ analysis: CompanyAnalysis; draft: ReviewDraft; row: ReviewRow } | null> {
  const analysis = await analyzeCompanyTaxForm(opts.companyId, opts.overrides ?? {})
  if (!analysis) return null
  const draft = buildReview({
    result: analysis.result,
    currentForm: analysis.company.taxForm,
    currentRyczaltRate: analysis.raw.ryczalt_rate != null ? Number(analysis.raw.ryczalt_rate) : null,
    monthsWithData: analysis.dataSource.months,
  })
  const row = await saveReview({ ...opts, draft })
  return { analysis, draft, row }
}

/** Historia sprawdzeń firm (najnowsze pierwsze). Brak tabeli = pusta lista i ready=false. */
export async function listReviews(companyIds: string[], limit = 500): Promise<{ rows: ReviewRow[]; ready: boolean }> {
  if (!companyIds.length) return { rows: [], ready: true }
  const db = createServiceRoleClient()
  const rows: ReviewRow[] = []
  for (let i = 0; i < companyIds.length; i += 100) {
    const { data, error } = await db
      .from(TABLE)
      .select(REVIEW_COLS)
      .in('company_id', companyIds.slice(i, i + 100))
      .order('created_at', { ascending: false })
      .limit(limit)
    if (error) {
      if (isMissingTable(error)) return { rows: [], ready: false }
      throw new Error(error.message)
    }
    rows.push(...((data ?? []) as ReviewRow[]))
  }
  rows.sort((a, b) => b.created_at.localeCompare(a.created_at))
  return { rows: rows.slice(0, limit), ready: true }
}

/** Księgowa oznacza rekomendację: przekazana klientowi / klient nie chce zmiany / z powrotem nowa. */
export async function setReviewStatus(opts: {
  id: string
  companyId: string
  status: 'nowa' | 'przekazana' | 'odrzucona'
  note: string | null
  userId: string
}) {
  const { data, error } = await createServiceRoleClient()
    .from(TABLE)
    .update({
      status: opts.status,
      status_note: opts.note,
      status_by: opts.userId,
      status_at: new Date().toISOString(),
    })
    .eq('id', opts.id)
    .eq('company_id', opts.companyId)
    .in('status', OPEN_STATUSES)
    .select(REVIEW_COLS)
    .maybeSingle()
  if (error) throw new Error(error.message)
  return data as ReviewRow | null
}

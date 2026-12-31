import { APP_LOCALE } from '@/lib/country'
import type { CompareOption, CompareResult } from '@/lib/tax-form-compare'
import { COMPANY_TAX_FORM_LABELS, type CompanyTaxForm } from '@/lib/tax-forms'

/**
 * Przegląd formy opodatkowania przez MiSKę (funkcje czyste, bez bazy).
 * Księgowa uruchamia sprawdzenie klienta (albo wszystkich klientów naraz); MiSKa zapisuje w historii, co
 * wyliczyła i co proponuje. Gdy klient potem zmieni formę, rekomendacja dostaje wynik: zgodnie z MiSKą albo inaczej.
 * To rekomendacja dla księgowej – MiSKa nigdy sama nie zmienia formy w danych firmy.
 */

/** Minimalna roczna oszczędność, od której MiSKa proponuje zmianę formy (mniejsze różnice to szum prognozy). */
export const MIN_SAVINGS = 1000

export type ReviewVerdict = 'zmiana' | 'bez_zmian' | 'brak_formy' | 'brak_danych'
export type ReviewStatus = 'nowa' | 'przekazana' | 'odrzucona' | 'zmieniona' | 'nieaktualna'
export type ReviewOutcome = 'zgodnie' | 'inaczej'
export type ReviewSource = 'reczne' | 'wszyscy' | 'miska'

/** Statusy, przy których rekomendacja czeka jeszcze na decyzję klienta (zmiana formy da jej wynik). */
export const OPEN_STATUSES: ReviewStatus[] = ['nowa', 'przekazana', 'odrzucona']

export const VERDICT_LABELS: Record<ReviewVerdict, string> = {
  zmiana: 'Warto zmienić formę',
  bez_zmian: 'Obecna forma jest dobra',
  brak_formy: 'Brak formy w danych firmy',
  brak_danych: 'Za mało danych',
}

export const STATUS_LABELS: Record<ReviewStatus, string> = {
  nowa: 'Nowa',
  przekazana: 'Przekazana klientowi',
  odrzucona: 'Klient nie chce zmiany',
  zmieniona: 'Klient zmienił formę',
  nieaktualna: 'Zastąpiona nowszym sprawdzeniem',
}

export const OUTCOME_LABELS: Record<ReviewOutcome, string> = {
  zgodnie: 'Zgodnie z MiSKą',
  inaczej: 'Inna forma niż proponowała MiSKa',
}

export interface ReviewDraft {
  year: number
  current_form: CompanyTaxForm
  current_ryczalt_rate: number | null
  recommended_form: CompareOption['key'] | null
  recommended_label: string | null
  verdict: ReviewVerdict
  current_total: number | null
  best_total: number | null
  savings: number
  revenue: number
  costs: number
  months_with_data: number
  options: CompareOption[]
}

/**
 * Wniosek z porównania: która forma jest najtańsza i czy różnica wobec obecnej formy jest warta zmiany.
 * Obecna forma niedostępna (np. ryczałt po przekroczeniu 2 mln EUR) = zawsze „warto zmienić”.
 */
export function buildReview(input: {
  result: CompareResult
  currentForm: CompanyTaxForm
  currentRyczaltRate: number | null
  monthsWithData: number
}): ReviewDraft {
  const { result, currentForm } = input
  const best = result.options.find(o => o.key === result.best) ?? null
  const current = result.options.find(o => o.key === currentForm) ?? null
  const base = {
    year: result.input.year,
    current_form: currentForm,
    current_ryczalt_rate: input.currentRyczaltRate,
    recommended_form: best?.key ?? null,
    recommended_label: best?.label ?? null,
    current_total: current ? current.total : null,
    best_total: best ? best.total : null,
    revenue: Math.round(result.input.revenue),
    costs: Math.round(result.input.costs),
    months_with_data: input.monthsWithData,
    options: result.options,
  }
  if (result.input.revenue <= 0 || !best) return { ...base, verdict: 'brak_danych', savings: 0 }
  if (currentForm === 'not_set') return { ...base, verdict: 'brak_formy', savings: 0 }
  if (!current) return { ...base, verdict: 'brak_danych', savings: 0 }
  const savings = Math.max(0, current.total - best.total)
  if (!current.available && best.key !== current.key) return { ...base, verdict: 'zmiana', savings }
  if (best.key === current.key || savings < MIN_SAVINGS)
    return {
      ...base,
      recommended_form: current.key,
      recommended_label: current.label,
      best_total: current.total,
      verdict: 'bez_zmian',
      savings: 0,
    }
  return { ...base, verdict: 'zmiana', savings }
}

/** Czy nowa forma klienta to ta, którą proponowała MiSKa (IP Box liczy się przy liniowym albo CIT). */
export function formMatchesRecommendation(recommended: string | null, newForm: CompanyTaxForm): boolean {
  if (!recommended) return false
  if (recommended === 'ip_box') return newForm === 'liniowy' || newForm === 'cit_9' || newForm === 'cit_19'
  return recommended === newForm
}

export interface OpenReview {
  id: string
  current_form: string
  recommended_form: string | null
  verdict: ReviewVerdict
  status: ReviewStatus
}

export interface ReviewResolution {
  id: string
  status: 'zmieniona'
  changed_to: CompanyTaxForm
  outcome: ReviewOutcome
}

/**
 * Klient zmienił formę: otwarte rekomendacje (nowa, przekazana, odrzucona) dostają wynik.
 * Bez zmiany formy (ta sama co przy sprawdzeniu) – nic się nie dzieje.
 */
export function resolveOnFormChange(open: OpenReview[], newForm: CompanyTaxForm): ReviewResolution[] {
  if (newForm === 'not_set') return []
  return open
    .filter(r => OPEN_STATUSES.includes(r.status) && r.current_form !== newForm)
    .map(r => ({
      id: r.id,
      status: 'zmieniona' as const,
      changed_to: newForm,
      outcome:
        r.verdict !== 'bez_zmian' && formMatchesRecommendation(r.recommended_form, newForm) ? 'zgodnie' : 'inaczej',
    }))
}

/**
 * Nowe sprawdzenie zastępuje wcześniejsze otwarte rekomendacje (żeby trafienie MiSKi liczyło się raz).
 * Gdy MiSKa proponuje to samo, nowe sprawdzenie przejmuje status nadany przez księgową (przekazana / odrzucona).
 */
export function inheritStatus(
  previous: { recommended_form: string | null; status: ReviewStatus; status_note: string | null }[],
  draft: Pick<ReviewDraft, 'recommended_form' | 'verdict'>,
): { status: ReviewStatus; status_note: string | null } {
  const same = previous.find(
    p => p.recommended_form === draft.recommended_form && (p.status === 'przekazana' || p.status === 'odrzucona'),
  )
  if (same && draft.verdict !== 'bez_zmian') return { status: same.status, status_note: same.status_note }
  return { status: 'nowa', status_note: null }
}

export interface ReviewStatsRow {
  verdict: ReviewVerdict
  status: ReviewStatus
  outcome: ReviewOutcome | null
  savings: number
}

/** Skuteczność MiSKi: ile rekomendacji zmiany, ile klientów zmieniło formę zgodnie z nią i ile to daje rocznie. */
export function reviewStats(rows: ReviewStatsRow[]) {
  const changes = rows.filter(r => r.verdict === 'zmiana' && r.status !== 'nieaktualna')
  const hits = changes.filter(r => r.outcome === 'zgodnie')
  return {
    recommended: changes.length,
    waiting: changes.filter(r => OPEN_STATUSES.includes(r.status)).length,
    hits: hits.length,
    other: changes.filter(r => r.outcome === 'inaczej').length,
    hitSavings: hits.reduce((s, r) => s + Number(r.savings || 0), 0),
    waitingSavings: changes
      .filter(r => OPEN_STATUSES.includes(r.status))
      .reduce((s, r) => s + Number(r.savings || 0), 0),
  }
}

const zl = (n: number) => `${Math.round(n).toLocaleString(APP_LOCALE)} zł`

/** Krótki opis wyniku (do historii, narzędzia MiSKi i powiadomień). */
export function reviewSummary(
  d: Pick<ReviewDraft, 'verdict' | 'current_form' | 'recommended_label' | 'savings' | 'months_with_data'>,
): string {
  const cur = COMPANY_TAX_FORM_LABELS[d.current_form]
  switch (d.verdict) {
    case 'zmiana':
      return `MiSKa proponuje: ${d.recommended_label} zamiast „${cur}” – orientacyjnie ${zl(d.savings)} mniej podatku i składki zdrowotnej rocznie.`
    case 'bez_zmian':
      return `Obecna forma „${cur}” jest najkorzystniejsza (albo różnica jest mniejsza niż ${zl(MIN_SAVINGS)} rocznie).`
    case 'brak_formy':
      return `Firma nie ma ustawionej formy opodatkowania. Najtańsza wg wyliczeń: ${d.recommended_label ?? 'brak'}.`
    default:
      return `Za mało danych w księdze (${d.months_with_data} z 12 miesięcy z zapisami, brak przychodu) – wpisz prognozę przychodów i kosztów.`
  }
}

/** Wiersz historii (tabela tax_form_reviews). */
export interface ReviewRow {
  id: string
  company_id: string
  created_by: string | null
  created_at: string
  source: ReviewSource
  year: number
  current_form: string
  current_ryczalt_rate: number | null
  recommended_form: string | null
  recommended_label: string | null
  verdict: ReviewVerdict
  current_total: number | null
  best_total: number | null
  savings: number
  revenue: number | null
  costs: number | null
  months_with_data: number | null
  options: unknown
  ai_text: string | null
  status: ReviewStatus
  status_note: string | null
  status_by: string | null
  status_at: string | null
  changed_to: string | null
  changed_at: string | null
  outcome: ReviewOutcome | null
}

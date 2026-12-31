/** Druga para oczu: prośba o sprawdzenie pliku przez inną osobę z biura przed wysyłką. */

export type ReviewStatus = 'requested' | 'approved' | 'changes' | 'cancelled'

export interface DocReview {
  id: string
  company_id: string
  source: string
  source_id: string
  label: string
  requested_by: string
  reviewer_id: string
  status: ReviewStatus
  request_note: string | null
  note: string | null
  created_at: string
  decided_at: string | null
}

export const REVIEW_SOURCES = ['jpk_v7'] as const

export const REVIEW_LABEL: Record<ReviewStatus, string> = {
  requested: 'Do sprawdzenia',
  approved: 'Sprawdzone',
  changes: 'Do poprawy',
  cancelled: 'Odwołane',
}

/** Najnowsza (nieodwołana) prośba dla każdego pliku. */
export function latestBySource(reviews: DocReview[]): Map<string, DocReview> {
  const out = new Map<string, DocReview>()
  for (const r of [...reviews].sort((a, b) => a.created_at.localeCompare(b.created_at))) {
    if (r.status === 'cancelled') continue
    out.set(r.source_id, r)
  }
  return out
}

/** Czy ostrzec przed wysyłką: prośba czeka albo plik oznaczono „Do poprawy”. */
export function sendWarning(r: DocReview | undefined): string | null {
  if (!r) return null
  if (r.status === 'requested') return 'Plik czeka na sprawdzenie przez drugą osobę.'
  if (r.status === 'changes') return `Plik oznaczono „Do poprawy”${r.note ? `: ${r.note}` : ''}.`
  return null
}

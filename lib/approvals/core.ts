/**
 * Ścieżki akceptacji faktur – część bez zależności serwerowych (UI, API, testy).
 *
 * Ścieżka ma rodzaj ('purchase' = koszty, 'sale' = sprzedaż przed wysyłką do KSeF), warunki
 * (kwota brutto od–do, kategoria kosztu) i kolejne etapy. W etapie wystarczy akceptacja jednej
 * z osób akceptujących; po ostatnim etapie faktura jest zaakceptowana.
 */

export type ApprovalKind = 'purchase' | 'sale'
export type ApprovalTarget = 'ksef' | 'sale'
export type ApprovalStatus = 'pending' | 'approved' | 'rejected'

export interface ApprovalStep {
  name: string
  approver_ids: string[]
}

export interface ApprovalPath {
  id: string
  company_id: string
  kind: ApprovalKind
  name: string
  min_amount: number | null
  max_amount: number | null
  category_id: string | null
  steps: ApprovalStep[]
  active: boolean
  created_at: string
}

export const APPROVAL_STATUS_LABELS: Record<ApprovalStatus, string> = {
  pending: 'Czeka na akceptację',
  approved: 'Zaakceptowana',
  rejected: 'Odrzucona w akceptacji',
}

export const APPROVAL_KIND_LABELS: Record<ApprovalKind, string> = {
  purchase: 'Koszty (faktury zakupu)',
  sale: 'Sprzedaż przed wysyłką do KSeF',
}

/** Porządkuje etapy z formularza: bez pustych, bez powtórzeń osób, nazwa domyślna „Etap N”. */
export function cleanSteps(v: unknown): ApprovalStep[] {
  if (!Array.isArray(v)) return []
  return v
    .map((s, i) => {
      const o = (s ?? {}) as { name?: unknown; approver_ids?: unknown }
      const ids = Array.isArray(o.approver_ids) ? [...new Set(o.approver_ids.map(String).filter(Boolean))] : []
      const name = typeof o.name === 'string' && o.name.trim() ? o.name.trim().slice(0, 80) : `Etap ${i + 1}`
      return { name, approver_ids: ids }
    })
    .filter(s => s.approver_ids.length > 0)
    .slice(0, 10)
}

/** Czy ścieżka pasuje do faktury (kwota brutto w PLN, kategoria kosztu). */
export function pathMatches(
  p: Pick<ApprovalPath, 'active' | 'min_amount' | 'max_amount' | 'category_id' | 'steps'>,
  inv: { gross: number; category_id?: string | null },
): boolean {
  if (!p.active || !p.steps?.length) return false
  if (p.min_amount !== null && p.min_amount !== undefined && inv.gross < Number(p.min_amount)) return false
  if (p.max_amount !== null && p.max_amount !== undefined && inv.gross > Number(p.max_amount)) return false
  if (p.category_id && p.category_id !== (inv.category_id ?? null)) return false
  return true
}

/**
 * Wybiera ścieżkę dla faktury: najpierw ścieżki z kategorią, potem z wyższym progiem kwoty,
 * przy remisie starsza. Brak pasującej = faktura nie wymaga akceptacji.
 */
export function matchPath<T extends ApprovalPath>(
  paths: T[],
  inv: { gross: number; category_id?: string | null },
): T | null {
  const fit = paths.filter(p => pathMatches(p, inv))
  fit.sort(
    (a, b) =>
      Number(!!b.category_id) - Number(!!a.category_id) ||
      Number(b.min_amount ?? 0) - Number(a.min_amount ?? 0) ||
      String(a.created_at).localeCompare(String(b.created_at)),
  )
  return fit[0] ?? null
}

/** Czy osoba może zdecydować na bieżącym etapie (akceptujący etapu albo administrator firmy). */
export function canActOnStep(
  path: Pick<ApprovalPath, 'steps'> | null,
  step: number | null,
  userId: string,
  isAdmin: boolean,
): boolean {
  if (!path || step === null || step < 0 || step >= path.steps.length) return false
  return isAdmin || path.steps[step].approver_ids.includes(userId)
}

/** Następny stan po decyzji na etapie. */
export function nextState(
  path: Pick<ApprovalPath, 'steps'>,
  step: number,
  action: 'approve' | 'reject',
): { status: ApprovalStatus; step: number } {
  if (action === 'reject') return { status: 'rejected', step }
  if (step + 1 >= path.steps.length) return { status: 'approved', step }
  return { status: 'pending', step: step + 1 }
}

/** Krótki opis stanu do listy, np. „Akceptacja 1/2”. */
export function approvalShortLabel(
  status: string | null | undefined,
  step: number | null | undefined,
  stepsCount: number | null | undefined,
): string | null {
  if (status === 'pending')
    return stepsCount && stepsCount > 1 ? `Akceptacja ${Number(step ?? 0) + 1}/${stepsCount}` : 'Do akceptacji'
  if (status === 'approved') return 'Zaakceptowana'
  if (status === 'rejected') return 'Odrzucona'
  return null
}

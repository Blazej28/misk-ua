import { NextResponse } from 'next/server'
import { accountantCompanyIds, canAccessCompany, jsonError, requireAccountantPanel } from '@/lib/auth/company-access'
import { keyRateLimited } from '@/lib/security/ip-rate-limit'
import { safeErrorStatus, safeErrorText } from '@/lib/security/safe-error'
import { ReviewsNotReady, listReviews, runAndSaveReview } from '@/lib/tax-form-review/server'

export const dynamic = 'force-dynamic'
export const maxDuration = 300

/** Klient sprawdzony w ostatnich dniach jest pomijany (kolejne kliknięcie sprawdza resztę). */
const SKIP_DAYS = 7
/** Czas pracy jednego wywołania (zapas do limitu funkcji). */
const BUDGET_MS = 230_000
const PARALLEL = 4

/**
 * Tylko firmy, w których księgowa ma uprawnienie „Podatki, rozliczenia i JPK” (finance) z zapisem – przegląd czyta
 * przychody i koszty z księgi i zapisuje rekomendację (jak przy sprawdzaniu jednej firmy; audyt A-03).
 */
async function financeWritableIds(user: { id: string; role?: string | null }, ids: string[]): Promise<string[]> {
  const ok = await Promise.all(ids.map(id => canAccessCompany(user, id, { permission: 'finance', write: true })))
  return ids.filter((_, i) => ok[i])
}

/**
 * POST /api/tax-form-review/wszyscy – Panel biura → „Przegląd form opodatkowania” → „Sprawdź wszystkich klientów”.
 * MiSKa liczy każdego klienta księgowej na danych z księgi (bez AI) i zapisuje wynik w historii.
 * Nic nie zmienia w danych firm – to tylko rekomendacje dla księgowej.
 */
export async function POST() {
  const u = await requireAccountantPanel()
  if (u.error) return u.error
  if (await keyRateLimited('tax-form-review-all', u.user.id, 6, 3_600_000))
    return jsonError(429, 'Przegląd wszystkich klientów można uruchomić najwyżej 6 razy na godzinę.')
  try {
    const ids = await financeWritableIds(u.user, await accountantCompanyIds(u.user.id))
    const { rows, ready } = await listReviews(ids, 5000)
    if (!ready) return jsonError(409, 'Historia przeglądu form opodatkowania będzie dostępna po migracji bazy 421.')
    const since = Date.now() - SKIP_DAYS * 86_400_000
    const recent = new Set(rows.filter(r => new Date(r.created_at).getTime() >= since).map(r => r.company_id))
    const todo = ids.filter(id => !recent.has(id))
    const started = Date.now()
    let checked = 0
    let changes = 0
    let failed = 0
    let i = 0
    const worker = async () => {
      while (i < todo.length && Date.now() - started < BUDGET_MS) {
        const id = todo[i++]
        try {
          const out = await runAndSaveReview({ companyId: id, userId: u.user.id, source: 'wszyscy' })
          if (out) {
            checked++
            if (out.draft.verdict === 'zmiana') changes++
          }
        } catch (e) {
          if (e instanceof ReviewsNotReady) throw e
          failed++
          console.error('[tax-form-review] firma', id, e instanceof Error ? e.message : e)
        }
      }
    }
    await Promise.all(Array.from({ length: PARALLEL }, worker))
    return NextResponse.json({
      ok: true,
      total: ids.length,
      skippedRecent: ids.length - todo.length,
      checked,
      changes,
      failed,
      remaining: Math.max(0, todo.length - i),
    })
  } catch (e) {
    if (e instanceof ReviewsNotReady)
      return jsonError(409, 'Historia przeglądu form opodatkowania będzie dostępna po migracji bazy 421.')
    return jsonError(safeErrorStatus(e), safeErrorText(e))
  }
}

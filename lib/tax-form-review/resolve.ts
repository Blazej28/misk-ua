import { createServiceRoleClient } from '@/lib/supabase/server'
import { isMissingTable } from '@/lib/db-missing'
import { normalizeTaxForm, type CompanyTaxForm } from '@/lib/tax-forms'
import { OPEN_STATUSES, resolveOnFormChange, type OpenReview } from './core'

const TABLE = 'tax_form_reviews'

/**
 * Klient zmienił formę opodatkowania (dane firmy albo „Forma opodatkowania w latach”): otwarte rekomendacje
 * MiSKi dostają wynik – zgodnie z MiSKą albo inna forma. Błędy nie blokują zapisu formy.
 */
export async function resolveReviewsAfterFormChange(companyId: string, newForm: CompanyTaxForm | string) {
  try {
    const form = normalizeTaxForm(newForm)
    if (form === 'not_set') return
    const db = createServiceRoleClient()
    const { data, error } = await db
      .from(TABLE)
      .select('id, current_form, recommended_form, verdict, status')
      .eq('company_id', companyId)
      .in('status', OPEN_STATUSES)
    if (error) {
      if (!isMissingTable(error)) console.error('resolveReviewsAfterFormChange', error.message)
      return
    }
    const now = new Date().toISOString()
    for (const r of resolveOnFormChange((data ?? []) as OpenReview[], form)) {
      await db
        .from(TABLE)
        .update({ status: r.status, changed_to: r.changed_to, changed_at: now, outcome: r.outcome })
        .eq('id', r.id)
    }
  } catch (e) {
    console.error('resolveReviewsAfterFormChange', e)
  }
}

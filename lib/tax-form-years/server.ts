import { createServiceRoleClient } from '@/lib/supabase/server'
import { isMissingTable } from '@/lib/db-missing'
import { normalizeTaxForm, isAccountingRecords } from '@/lib/tax-forms'
import { resolveReviewsAfterFormChange } from '@/lib/tax-form-review/resolve'
import { currentYearPl, entriesAfterChange, type TaxFormValueLite, type TaxFormYear } from './core'

const COLS = 'year, tax_form, accounting_records, ryczalt_rate, note, created_at'

/** Historia formy opodatkowania firmy (rosnąco po roku). Brak tabeli (przed migracją 318) = pusta lista. */
export async function loadTaxFormYears(companyId: string): Promise<{ rows: TaxFormYear[]; ready: boolean }> {
  const { data, error } = await createServiceRoleClient()
    .from('company_tax_form_years')
    .select(COLS)
    .eq('company_id', companyId)
    .order('year')
  if (error) {
    if (isMissingTable(error)) return { rows: [], ready: false }
    throw new Error(error.message)
  }
  return {
    ready: true,
    rows: (data ?? []).map(r => ({
      year: Number(r.year),
      tax_form: normalizeTaxForm(r.tax_form),
      accounting_records: isAccountingRecords(r.accounting_records) ? r.accounting_records : null,
      ryczalt_rate: r.ryczalt_rate != null ? Number(r.ryczalt_rate) : null,
      note: r.note,
      created_at: r.created_at,
    })),
  }
}

export async function upsertTaxFormYears(companyId: string, rows: TaxFormYear[], userId: string | null) {
  if (!rows.length) return
  const now = new Date().toISOString()
  const { error } = await createServiceRoleClient()
    .from('company_tax_form_years')
    .upsert(
      rows.map(r => ({
        company_id: companyId,
        year: r.year,
        tax_form: r.tax_form,
        accounting_records: r.accounting_records,
        ryczalt_rate: r.ryczalt_rate,
        note: r.note ?? null,
        created_by: userId,
        updated_at: now,
      })),
      { onConflict: 'company_id,year' },
    )
  if (error && !isMissingTable(error)) throw new Error(error.message)
  // Zmiana formy na bieżący albo przyszły rok = decyzja klienta: wynik dla rekomendacji MiSKi (przegląd formy)
  const latest = [...rows].sort((a, b) => b.year - a.year)[0]
  if (!error && latest && latest.year >= currentYearPl())
    await resolveReviewsAfterFormChange(companyId, latest.tax_form)
}

/**
 * Po zmianie formy w danych firmy („Moi klienci” → „Edytuj dane”, rejestracja) dopisuje historię sama:
 * nowa forma od bieżącego roku, a przy pierwszej zmianie także poprzednia forma na zeszły rok.
 * Błędy nie blokują zapisu danych firmy.
 */
export async function recordTaxFormChange(opts: {
  companyId: string
  before: TaxFormValueLite | null
  after: TaxFormValueLite
  companyCreatedAt?: string | null
  userId: string | null
}) {
  try {
    const { rows, ready } = await loadTaxFormYears(opts.companyId)
    if (!ready) return
    const created = opts.companyCreatedAt ? new Date(opts.companyCreatedAt) : null
    const entries = entriesAfterChange({
      before: opts.before,
      after: opts.after,
      history: rows,
      year: currentYearPl(),
      companyCreatedYear: created && !isNaN(created.getTime()) ? currentYearPl(created) : null,
    })
    await upsertTaxFormYears(opts.companyId, entries, opts.userId)
  } catch (e) {
    console.error('recordTaxFormChange', e)
  }
}

import { createServiceRoleClient } from '@/lib/supabase/server'
import { isMissingTable } from '@/lib/db-missing'
import { prepareCashReport, rowToCashReport, sameReport, type CashReport, type CashReportInput } from './core'
import { allRows, rowsIn } from '@/lib/supabase/fetch-all'

/** Komunikat, gdy w bazie nie ma jeszcze tabeli sprzedaży z kasy. */
export const CASH_TABLE_MISSING =
  'Baza nie ma jeszcze tabeli sprzedaży z kasy. Uruchom skrypt SQL 072-sprzedaz-z-kasy.sql.'

/**
 * Raporty kasowe firmy, których miesiąc rozliczenia (period_month) mieści się w zakresie RRRR-MM.
 * Brak tabeli = pusta lista (funkcja działa przed uruchomieniem skryptu SQL).
 */
export async function loadCashReports(
  companyId: string,
  opts: { fromMonth?: string; toMonth?: string; withDocuments?: boolean; createdBy?: string } = {},
): Promise<{ reports: CashReport[]; ready: boolean }> {
  const supabase = createServiceRoleClient()
  let q = supabase.from('cash_register_reports').select('*').eq('company_id', companyId)
  if (opts.fromMonth) q = q.gte('period_month', opts.fromMonth)
  if (opts.toMonth) q = q.lte('period_month', opts.toMonth)
  if (opts.createdBy) q = q.eq('created_by', opts.createdBy)
  const { data, error } = await allRows(q.order('date_from', { ascending: false }))
  if (error) {
    if (isMissingTable(error)) return { reports: [], ready: false }
    throw new Error(error.message)
  }
  const reports = (data ?? []).map(r => rowToCashReport(r as Record<string, unknown>))
  if (opts.withDocuments) {
    const ids = [...new Set(reports.map(r => r.document_id).filter(Boolean))] as string[]
    if (ids.length) {
      const { data: docs, error: docErr } = await rowsIn(ids, part =>
        supabase.from('documents').select('id, file_name, file_url, mime_type').in('id', part),
      )
      if (docErr) throw new Error(docErr.message)
      const by = new Map((docs ?? []).map(d => [d.id, d]))
      for (const r of reports) r.document = r.document_id ? (by.get(r.document_id) ?? null) : null
    }
  }
  return { reports, ready: true }
}

/**
 * Zapisuje raporty (z odczytu AI albo ręcznie). Raport, który już jest (te same daty, rodzaj i brutto), pomijamy.
 * Zwraca zapisane raporty, pominięte duplikaty i błędy pojedynczych raportów.
 */
export async function saveCashReports(opts: {
  companyId: string
  inputs: CashReportInput[]
  documentId?: string | null
  source: 'ai' | 'manual' | 'demo'
  userId?: string | null
  /** Dodatkowa uwaga do sprawdzenia (np. niepewny odczyt AI) */
  verifyNote?: string | null
}): Promise<{ saved: CashReport[]; duplicates: number; errors: string[]; ready: boolean }> {
  const supabase = createServiceRoleClient()
  const errors: string[] = []
  const prepared = []
  for (const input of opts.inputs) {
    const p = prepareCashReport(input)
    if ('error' in p) errors.push(p.error)
    else prepared.push(p.report)
  }
  if (!prepared.length) return { saved: [], duplicates: 0, errors, ready: true }

  const dates = prepared.flatMap(p => [p.date_from, p.date_to]).sort()
  const { data: existing, error: exErr } = await supabase
    .from('cash_register_reports')
    .select('report_type, date_from, date_to, gross_total')
    .eq('company_id', opts.companyId)
    .gte('date_from', dates[0])
    .lte('date_to', dates[dates.length - 1])
  if (exErr) {
    if (isMissingTable(exErr)) return { saved: [], duplicates: 0, errors: [CASH_TABLE_MISSING], ready: false }
    throw new Error(exErr.message)
  }
  const known = (existing ?? []).map(e => ({ ...e, gross_total: Number(e.gross_total) })) as Pick<
    CashReport,
    'report_type' | 'date_from' | 'date_to' | 'gross_total'
  >[]
  let duplicates = 0
  const rows: Record<string, unknown>[] = []
  for (const p of prepared) {
    if (known.some(k => sameReport(k, p))) {
      duplicates++
      continue
    }
    known.push(p)
    const extra = opts.verifyNote && opts.source === 'ai' ? opts.verifyNote : null
    rows.push({
      ...p,
      status: extra ? 'to_verify' : p.status,
      verification_note: [p.verification_note, extra].filter(Boolean).join('. ') || null,
      company_id: opts.companyId,
      document_id: opts.documentId ?? null,
      source: opts.source,
      created_by: opts.userId ?? null,
    })
  }
  if (!rows.length) return { saved: [], duplicates, errors, ready: true }
  const { data, error } = await supabase.from('cash_register_reports').insert(rows).select('*')
  if (error) {
    if (isMissingTable(error)) return { saved: [], duplicates, errors: [CASH_TABLE_MISSING], ready: false }
    throw new Error(error.message)
  }
  return {
    saved: (data ?? []).map(r => rowToCashReport(r as Record<string, unknown>)),
    duplicates,
    errors,
    ready: true,
  }
}

import type { CashReportInput, CashReportType } from '@/lib/cash-register/core'

const TYPES: CashReportType[] = ['monthly', 'daily', 'periodic', 'summary']

/** Sprzedaż z kasy dodaje i poprawia osoba z prawem do faktur sprzedaży albo do dokumentów. */
export const canWriteCash = (perms: string[]) => perms.includes('invoices') || perms.includes('documents')

const numOrNull = (v: unknown) => {
  if (v === null || v === undefined || v === '') return null
  const n = Number(String(v).replace(/\s/g, '').replace(',', '.'))
  return Number.isFinite(n) ? n : null
}

/** Dane raportu z treści żądania (formularz ręczny albo poprawka). */
export function cashInputFromBody(b: Record<string, unknown>): CashReportInput {
  const type = TYPES.includes(b.report_type as CashReportType) ? (b.report_type as CashReportType) : 'monthly'
  const lines = Array.isArray(b.vat_breakdown) ? (b.vat_breakdown as Record<string, unknown>[]) : []
  return {
    report_type: type,
    date_from: String(b.date_from ?? ''),
    date_to: String(b.date_to ?? b.date_from ?? ''),
    report_number: typeof b.report_number === 'string' ? b.report_number : null,
    register_number: typeof b.register_number === 'string' ? b.register_number : null,
    receipts_count: numOrNull(b.receipts_count),
    gross_total: numOrNull(b.gross_total),
    cancelled_count: numOrNull(b.cancelled_count),
    cancelled_total: numOrNull(b.cancelled_total),
    notes: typeof b.notes === 'string' ? b.notes : null,
    vat_breakdown: lines.map(l => ({
      rate: String(l.rate ?? '') as never,
      net: numOrNull(l.net) ?? undefined,
      vat: numOrNull(l.vat) ?? undefined,
      gross: numOrNull(l.gross) ?? undefined,
    })),
  }
}

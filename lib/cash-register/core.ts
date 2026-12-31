/**
 * Sprzedaż z kasy fiskalnej: raporty miesięczne (okresowe) i dobowe.
 * Moduł bez zależności serwerowych: typy, przeliczenia i sprawdzenie sum, używany w API i w UI.
 */

export type CashRate = '20' | '14' | '7' | '0' | 'zw'
export const CASH_RATES: CashRate[] = ['20', '14', '7', '0', 'zw']
export const CASH_RATE_PERCENT: Record<CashRate, number> = { '20': 20, '14': 14, '7': 7, '0': 0, zw: 0 }
/** Litery PTU na kasach (A 23%, B 8%, C 5%, D 0%, E zw) — tylko podpowiedź, kasa może mieć inne przypisanie. */
export const CASH_RATE_LABEL: Record<CashRate, string> = {
  '20': '20%',
  '14': '14%',
  '7': '7%',
  '0': '0%',
  zw: 'без ПДВ',
}

export type CashReportType = 'monthly' | 'daily' | 'periodic' | 'summary'
export const CASH_REPORT_TYPE_LABEL: Record<CashReportType, string> = {
  monthly: 'raport miesięczny',
  daily: 'raport dobowy',
  periodic: 'raport okresowy',
  summary: 'zestawienie paragonów',
}

export interface CashBreakdownLine {
  rate: CashRate
  net: number
  vat: number
  gross: number
}

export interface CashReport {
  id: string
  company_id: string
  report_type: CashReportType
  period_month: string
  date_from: string
  date_to: string
  report_number: string | null
  register_number: string | null
  receipts_count: number | null
  net_total: number
  vat_total: number
  gross_total: number
  vat_breakdown: CashBreakdownLine[]
  cancelled_count: number | null
  cancelled_total: number | null
  document_id: string | null
  status: 'ok' | 'to_verify'
  verification_note: string | null
  source: 'ai' | 'manual' | 'demo'
  notes: string | null
  created_at: string
  /** Plik skanu (dołączany przy liście) */
  document?: { id: string; file_name: string; file_url: string | null; mime_type: string | null } | null
}

/** Dane raportu do zapisu (z formularza albo z odczytu AI). */
export interface CashReportInput {
  report_type: CashReportType
  date_from: string
  date_to: string
  report_number?: string | null
  register_number?: string | null
  receipts_count?: number | null
  gross_total?: number | null
  vat_breakdown: Partial<CashBreakdownLine>[]
  cancelled_count?: number | null
  cancelled_total?: number | null
  notes?: string | null
}

export const r2 = (n: number) => Math.round((Number(n) || 0) * 100) / 100

const ISO = /^\d{4}-\d{2}-\d{2}$/
export const isIsoDate = (s: unknown): s is string =>
  typeof s === 'string' && ISO.test(s) && !Number.isNaN(Date.parse(s))

export function normalizeRate(v: unknown): CashRate | null {
  const s = String(v ?? '')
    .toLowerCase()
    .replace('%', '')
    .replace(',', '.')
    .trim()
  if (s === '20' || s === 'a' || s === 'а') return '20'
  if (s === '14') return '14'
  if (s === '7') return '7'
  if (s === '0') return '0'
  if (s === 'zw' || s === 'zw.' || s === 'bez' || /^без/.test(s) || /^звільн/.test(s)) return 'zw'
  return null
}

/**
 * Uzupełnia brakujące kwoty w linii stawki: z brutto liczy netto i VAT (kasa liczy podatek od brutto),
 * z netto liczy VAT i brutto. Zwraca null dla pustej linii.
 */
export function completeLine(l: Partial<CashBreakdownLine>): CashBreakdownLine | null {
  const rate = normalizeRate(l.rate)
  if (!rate) return null
  const p = CASH_RATE_PERCENT[rate]
  let net = l.net != null && Number.isFinite(Number(l.net)) ? r2(Number(l.net)) : null
  let vat = l.vat != null && Number.isFinite(Number(l.vat)) ? r2(Number(l.vat)) : null
  let gross = l.gross != null && Number.isFinite(Number(l.gross)) ? r2(Number(l.gross)) : null
  if (gross == null && net != null && vat != null) gross = r2(net + vat)
  if (gross != null && vat == null) vat = p ? r2((gross * p) / (100 + p)) : 0
  if (gross != null && net == null) net = r2(gross - (vat ?? 0))
  if (net != null && vat == null) vat = r2((net * p) / 100)
  if (net != null && gross == null) gross = r2(net + (vat ?? 0))
  if (net == null || vat == null || gross == null) return null
  if (!net && !vat && !gross) return null
  return { rate, net, vat, gross }
}

/** Łączy linie tej samej stawki i sortuje wg CASH_RATES. */
export function mergeBreakdown(lines: Partial<CashBreakdownLine>[]): CashBreakdownLine[] {
  const by = new Map<CashRate, CashBreakdownLine>()
  for (const raw of lines) {
    const l = completeLine(raw)
    if (!l) continue
    const prev = by.get(l.rate)
    by.set(
      l.rate,
      prev
        ? { rate: l.rate, net: r2(prev.net + l.net), vat: r2(prev.vat + l.vat), gross: r2(prev.gross + l.gross) }
        : l,
    )
  }
  return CASH_RATES.filter(r => by.has(r)).map(r => by.get(r)!)
}

export function totalsOf(lines: CashBreakdownLine[]) {
  return {
    net: r2(lines.reduce((s, l) => s + l.net, 0)),
    vat: r2(lines.reduce((s, l) => s + l.vat, 0)),
    gross: r2(lines.reduce((s, l) => s + l.gross, 0)),
  }
}

/** Miesiąc rozliczenia raportu: miesiąc daty końcowej (raport miesięczny drukuje się w pierwszych dniach następnego). */
export function periodOf(dateFrom: string, dateTo: string): string {
  return (dateTo || dateFrom).slice(0, 7)
}

export interface PreparedCashReport {
  report_type: CashReportType
  period_month: string
  date_from: string
  date_to: string
  report_number: string | null
  register_number: string | null
  receipts_count: number | null
  net_total: number
  vat_total: number
  gross_total: number
  vat_breakdown: CashBreakdownLine[]
  cancelled_count: number | null
  cancelled_total: number | null
  notes: string | null
  status: 'ok' | 'to_verify'
  verification_note: string | null
}

const intOrNull = (v: unknown) =>
  v == null || v === '' || !Number.isFinite(Number(v)) ? null : Math.max(0, Math.round(Number(v)))
const textOrNull = (v: unknown, max = 100) => {
  const s = String(v ?? '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max)
  return s || null
}

/** Sprawdza i porządkuje raport przed zapisem. Zwraca błąd, gdy brak dat albo kwot. */
export function prepareCashReport(input: CashReportInput): { report: PreparedCashReport } | { error: string } {
  if (!isIsoDate(input.date_from) || !isIsoDate(input.date_to)) return { error: 'Podaj okres raportu (daty od i do).' }
  if (input.date_to < input.date_from) return { error: 'Data końca raportu jest przed datą początku.' }
  const lines = mergeBreakdown(input.vat_breakdown ?? [])
  if (!lines.length) return { error: 'Podaj sprzedaż przynajmniej w jednej stawce VAT.' }
  const t = totalsOf(lines)
  const notes: string[] = []
  const declared =
    input.gross_total != null && Number.isFinite(Number(input.gross_total)) ? r2(Number(input.gross_total)) : null
  if (declared != null && Math.abs(declared - t.gross) > 0.05) {
    notes.push(
      `Suma stawek (${t.gross.toFixed(2)} грн) różni się od sumy brutto z raportu (${declared.toFixed(2)} грн)`,
    )
  }
  for (const l of lines) {
    const p = CASH_RATE_PERCENT[l.rate]
    const expected = p ? r2((l.gross * p) / (100 + p)) : 0
    if (Math.abs(expected - l.vat) > Math.max(0.05, l.gross * 0.002))
      notes.push(`VAT w stawce ${CASH_RATE_LABEL[l.rate]} nie pasuje do kwoty brutto`)
  }
  const crossesMonth = input.date_from.slice(0, 7) !== input.date_to.slice(0, 7)
  if (crossesMonth) notes.push('Raport obejmuje dni z dwóch miesięcy: sprawdź, do którego miesiąca należy')
  return {
    report: {
      report_type: input.report_type,
      period_month: periodOf(input.date_from, input.date_to),
      date_from: input.date_from,
      date_to: input.date_to,
      report_number: textOrNull(input.report_number),
      register_number: textOrNull(input.register_number),
      receipts_count: intOrNull(input.receipts_count),
      net_total: t.net,
      vat_total: t.vat,
      gross_total: t.gross,
      vat_breakdown: lines,
      cancelled_count: intOrNull(input.cancelled_count),
      cancelled_total:
        input.cancelled_total != null && Number.isFinite(Number(input.cancelled_total))
          ? r2(Math.abs(Number(input.cancelled_total)))
          : null,
      notes: textOrNull(input.notes, 1000),
      status: notes.length ? 'to_verify' : 'ok',
      verification_note: notes.length ? notes.join('. ') : null,
    },
  }
}

/** Raport z bazy: liczby jako number. */
export function rowToCashReport(r: Record<string, unknown>): CashReport {
  const n = (v: unknown) => (v == null ? 0 : Number(v))
  return {
    ...(r as unknown as CashReport),
    receipts_count: r.receipts_count == null ? null : Number(r.receipts_count),
    cancelled_count: r.cancelled_count == null ? null : Number(r.cancelled_count),
    cancelled_total: r.cancelled_total == null ? null : Number(r.cancelled_total),
    net_total: n(r.net_total),
    vat_total: n(r.vat_total),
    gross_total: n(r.gross_total),
    vat_breakdown: Array.isArray(r.vat_breakdown)
      ? (r.vat_breakdown as Record<string, unknown>[]).map(l => ({
          rate: (normalizeRate(l.rate) ?? '20') as CashRate,
          net: n(l.net),
          vat: n(l.vat),
          gross: n(l.gross),
        }))
      : [],
  }
}

/** Suma raportów (np. miesiąc): kwoty, stawki, liczba paragonów. */
export function sumCashReports(
  reports: Pick<CashReport, 'net_total' | 'vat_total' | 'gross_total' | 'receipts_count' | 'vat_breakdown'>[],
) {
  const lines = mergeBreakdown(reports.flatMap(r => r.vat_breakdown))
  return {
    count: reports.length,
    receipts: reports.reduce((s, r) => s + (r.receipts_count ?? 0), 0),
    net: r2(reports.reduce((s, r) => s + r.net_total, 0)),
    vat: r2(reports.reduce((s, r) => s + r.vat_total, 0)),
    gross: r2(reports.reduce((s, r) => s + r.gross_total, 0)),
    breakdown: lines,
  }
}

/** Ten sam raport wgrany drugi raz (te same daty, rodzaj i brutto). */
export function sameReport(
  a: Pick<CashReport, 'report_type' | 'date_from' | 'date_to' | 'gross_total'>,
  b: Pick<CashReport, 'report_type' | 'date_from' | 'date_to' | 'gross_total'>,
) {
  return (
    a.report_type === b.report_type &&
    a.date_from === b.date_from &&
    a.date_to === b.date_to &&
    Math.abs(Number(a.gross_total) - Number(b.gross_total)) < 0.01
  )
}

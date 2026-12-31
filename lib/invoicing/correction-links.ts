import type { SupabaseClient } from '@supabase/supabase-js'
import { chunks, allRows } from '@/lib/supabase/fetch-all'
import { round2 } from '@/lib/utils'
import { CORRECTION_KINDS, isCorrectionKind } from './kinds'

/**
 * Powiązanie faktury sprzedaży z jej korektami wystawionymi w MiSK – w obie strony (lista Sprzedaż, karta faktury).
 * Korektę wiąże corrected_invoice_id (faktura z MiSK) albo corrected_ksef_number (faktura pobrana z KSeF).
 * Tylko odczyt: „skorygowana do zera” wynika z kwot i nie zapisuje żadnej wpłaty.
 */

export interface CorrectionLink {
  id: string
  number: string | null
  issue_date: string | null
}

export interface CorrectedInvoiceLink extends CorrectionLink {
  /** app: karta /invoices/sales; ksef: karta /ksef; null: faktury nie ma w MiSK (sam numer) */
  source: 'app' | 'ksef' | null
}

export interface CorrectionInfo {
  /** Wystawione korekty tej faktury, od najstarszej */
  corrections?: CorrectionLink[]
  /** Faktura, której dotyczy ta korekta */
  correction_of?: CorrectedInvoiceLink | null
  /** Brutto faktury razem z korektami (tylko gdy korekty zmieniły kwotę) */
  gross_after_corrections?: number
  /** Niezapłacona faktura i jej korekty dają razem 0 – ani faktury, ani korekty nie trzeba opłacać */
  corrected_to_zero?: boolean
}

export interface KorRow {
  id: string
  number: string | null
  issue_date: string | null
  gross_total: number | string | null
  ksef_status?: string | null
  corrected_invoice_id: string | null
  corrected_ksef_number: string | null
  corrected_number?: string | null
  corrected_issue_date?: string | null
}

export interface OriginalRow {
  id: string
  source: 'app' | 'ksef'
  number: string | null
  issue_date: string | null
  ksef_number: string | null
  gross_total: number | string | null
  payment_status: string | null
  paid_amount: number | string | null
}

export interface LinkableRow {
  id: string
  kind: string
  source?: string
  ksef_number: string | null
  corrected_invoice_id?: string | null
  corrected_ksef_number?: string | null
  payment_status?: string | null
}

/** Korekta odrzucona przez KSeF nie zmienia kwoty faktury (odnośnik zostaje). */
const counts = (k: KorRow) => k.ksef_status !== 'rejected' && k.ksef_status !== 'error'

const isFor = (k: KorRow, o: { id: string; source?: string; ksef_number: string | null }) =>
  k.corrected_invoice_id
    ? (o.source ?? 'app') === 'app' && k.corrected_invoice_id === o.id
    : !!k.corrected_ksef_number && k.corrected_ksef_number === o.ksef_number

function balance(o: OriginalRow, kors: KorRow[]) {
  const own = kors.filter(k => isFor(k, o) && counts(k))
  const gross = round2(own.reduce((s, k) => s + (Number(k.gross_total) || 0), Number(o.gross_total) || 0))
  const untouched = o.payment_status !== 'paid' && Math.abs(Number(o.paid_amount) || 0) < 0.005
  return {
    gross,
    changed: Math.abs(gross - (Number(o.gross_total) || 0)) >= 0.005,
    zero: own.length > 0 && untouched && (Number(o.gross_total) || 0) > 0 && Math.abs(gross) < 0.005,
  }
}

/** Czysta część: dopisuje powiązania do wierszy (kors = wystawione korekty od najstarszej). */
export function linkCorrections<T extends LinkableRow>(
  rows: T[],
  kors: KorRow[],
  originals: OriginalRow[],
): (T & CorrectionInfo)[] {
  return rows.map(r => {
    if (isCorrectionKind(r.kind)) {
      const ref = kors.find(k => k.id === r.id) ?? (r as unknown as KorRow)
      if (!ref.corrected_invoice_id && !ref.corrected_ksef_number) return r
      const o = originals.find(x => isFor(ref, x))
      const correction_of: CorrectedInvoiceLink | null = o
        ? { id: o.id, source: o.source, number: o.number, issue_date: o.issue_date }
        : ref.corrected_number
          ? { id: '', source: null, number: ref.corrected_number, issue_date: ref.corrected_issue_date ?? null }
          : null
      const zero = !!o && kors.some(k => k.id === r.id && counts(k)) && balance(o, kors).zero
      return { ...r, correction_of, ...(zero && r.payment_status !== 'paid' ? { corrected_to_zero: true } : {}) }
    }
    const own = kors.filter(k => isFor(k, r))
    if (!own.length) return r
    const o = originals.find(x => x.id === r.id && x.source === (r.source ?? 'app'))
    const b = o ? balance(o, kors) : null
    return {
      ...r,
      corrections: own.map(k => ({ id: k.id, number: k.number, issue_date: k.issue_date })),
      ...(b?.changed ? { gross_after_corrections: b.gross } : {}),
      ...(b?.zero ? { corrected_to_zero: true } : {}),
    }
  })
}

const KOR_COLS =
  'id, number, issue_date, gross_total, ksef_status, corrected_invoice_id, corrected_ksef_number, corrected_number, corrected_issue_date, created_at'

/** Wczytuje korekty i faktury korygowane niezależnie od filtrów listy (korekta bywa w innym miesiącu niż faktura). */
export async function withCorrectionLinks<T extends LinkableRow>(
  supabase: SupabaseClient,
  companyId: string,
  rows: T[],
): Promise<(T & CorrectionInfo)[]> {
  const uniq = (list: (string | null | undefined)[]) => [...new Set(list.filter(Boolean))] as string[]
  const isKor = (r: T) => isCorrectionKind(r.kind)
  const appIds = uniq(rows.map(r => (isKor(r) ? r.corrected_invoice_id : (r.source ?? 'app') === 'app' ? r.id : null)))
  const ksefNumbers = uniq(
    rows.map(r => (isKor(r) ? (r.corrected_invoice_id ? null : r.corrected_ksef_number) : r.ksef_number)),
  )
  if (!appIds.length && !ksefNumbers.length) return rows
  const korsBy = (column: 'corrected_invoice_id' | 'corrected_ksef_number', part: string[]) =>
    allRows(
      supabase
        .from('sales_invoices')
        .select(KOR_COLS)
        .eq('company_id', companyId)
        .in('kind', [...CORRECTION_KINDS])
        .eq('status', 'issued')
        .in(column, part),
    )
  const found = await Promise.all([
    ...chunks(appIds, 100).map(p => korsBy('corrected_invoice_id', p)),
    ...chunks(ksefNumbers, 100).map(p => korsBy('corrected_ksef_number', p)),
  ])
  const korErr = found.find(f => f.error)?.error
  if (korErr) throw new Error(korErr.message)
  const kors = [
    ...new Map(
      found.flatMap(f => (f.data ?? []) as unknown as (KorRow & { created_at: string })[]).map(k => [k.id, k]),
    ).values(),
  ].sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)))
  if (!kors.length) return linkCorrections(rows, [], [])

  const origIds = uniq(kors.map(k => k.corrected_invoice_id))
  const origNumbers = uniq(kors.map(k => (k.corrected_invoice_id ? null : k.corrected_ksef_number)))
  const [app, ksef] = await Promise.all([
    Promise.all(
      chunks(origIds, 100).map(p =>
        supabase
          .from('sales_invoices')
          .select('id, number, issue_date, ksef_number, gross_total, payment_status, paid_amount')
          .eq('company_id', companyId)
          .in('id', p),
      ),
    ),
    Promise.all(
      chunks(origNumbers, 100).map(p =>
        allRows(
          supabase
            .from('ksef_imported_invoices')
            .select('id, invoice_number, issue_date, ksef_number, gross_amount, payment_status, paid_amount')
            .eq('company_id', companyId)
            .eq('subject_type', 'Subject1')
            .in('ksef_number', p),
        ),
      ),
    ),
  ])
  const err = [...app, ...ksef].find(f => f.error)?.error
  if (err) throw new Error(err.message)
  const originals: OriginalRow[] = [
    ...app.flatMap(f => (f.data ?? []).map(o => ({ ...o, source: 'app' as const }) as OriginalRow)),
    ...ksef.flatMap(f =>
      (f.data ?? []).map(
        o => ({ ...o, source: 'ksef' as const, number: o.invoice_number, gross_total: o.gross_amount }) as OriginalRow,
      ),
    ),
  ]
  return linkCorrections(rows, kors, originals)
}

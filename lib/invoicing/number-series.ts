import { hasTaxIdLength } from '@/lib/country/ua/ids'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { detectSeriesFromKsef, patternOfNumber, previewNextNumber, type DetectedNumbering } from './ksef-numbering'
import {
  DEFAULT_CORRECTION_PATTERN,
  DEFAULT_NUMBER_PATTERN,
  validateNumberPattern,
  type NumberReset,
} from './numbering'
import { cleanNip } from './validators'
import { looksLikeCorrectionPattern, seriesForSplitPayment, seriesKeyOf } from './series-pick'
import { isCorrectionKind } from './kinds'

export {
  looksLikeCorrectionPattern,
  looksLikeSplitPaymentPattern,
  seriesForSplitPayment,
  seriesKeyOf,
} from './series-pick'

/**
 * Kilka serii numeracji faktur w jednej firmie (np. FMPP/… z MPP, OBE/… z odwrotnym obciążeniem, …/MM/RRRR bez MPP).
 * Główna seria = wzór z Ustawień faktur (albo najczęstszy z KSeF) i licznik „VAT”; pozostałe serie wykrywamy
 * z faktur sprzedaży w KSeF, a każda ma własny licznik „VAT:<wzór>”. Faktura zapamiętuje wybraną serię (number_pattern).
 */

/** Klucz licznika w invoice_counters. */
export function counterKey(pattern: string, mainPattern: string): string {
  return seriesKeyOf(pattern) === seriesKeyOf(mainPattern) ? 'VAT' : `VAT:${seriesKeyOf(pattern)}`.slice(0, 100)
}

export interface SeriesOption {
  pattern: string
  reset: NumberReset
  main: boolean
  next: string
  last: string | null
  count: number
}

export interface NumberingContext {
  main: { pattern: string; reset: NumberReset }
  correction: string
  /** Wszystkie serie (główna pierwsza), bez serii korekt */
  series: { pattern: string; reset: NumberReset; main: boolean; detected: DetectedNumbering | null }[]
}

export async function numberingContext(companyId: string): Promise<NumberingContext> {
  const supabase = createServiceRoleClient()
  const { data: s } = await supabase
    .from('invoice_settings')
    .select('number_pattern, number_reset, correction_pattern, only_this_app')
    .eq('company_id', companyId)
    .maybeSingle()
  // „Fakturuję tylko w MiSKa”: serie i ostatnie numery także z faktur przeniesionych z poprzedniego programu
  const detected = await detectSeriesFromKsef(supabase, companyId, !!s?.only_this_app)
  const correction =
    (s?.correction_pattern as string | undefined) ??
    detected.find(d => looksLikeCorrectionPattern(d.pattern))?.pattern ??
    DEFAULT_CORRECTION_PATTERN
  const nonCorrection = detected.filter(
    d => seriesKeyOf(d.pattern) !== seriesKeyOf(correction) && !looksLikeCorrectionPattern(d.pattern),
  )
  const mainPattern = (s?.number_pattern as string | undefined) ?? nonCorrection[0]?.pattern ?? DEFAULT_NUMBER_PATTERN
  const mainReset = ((s?.number_reset as NumberReset | undefined) ??
    nonCorrection.find(d => d.pattern === mainPattern)?.reset ??
    'monthly') as NumberReset
  const series: NumberingContext['series'] = [
    {
      pattern: mainPattern,
      reset: mainReset,
      main: true,
      detected: nonCorrection.find(d => seriesKeyOf(d.pattern) === seriesKeyOf(mainPattern)) ?? null,
    },
  ]
  for (const d of nonCorrection) {
    if (series.some(x => seriesKeyOf(x.pattern) === seriesKeyOf(d.pattern))) continue
    if (validateNumberPattern(d.pattern, d.reset)) continue
    series.push({ pattern: d.pattern, reset: d.reset, main: false, detected: d })
  }
  return { main: { pattern: mainPattern, reset: mainReset }, correction, series }
}

/**
 * Wzór i licznik dla faktury: wybrana seria (jeśli należy do firmy) albo główna.
 * Z `splitPayment` seria MPP (FMPP/…) idzie tylko na faktury z mechanizmem podzielonej płatności.
 */
export function resolveSeries(
  ctx: NumberingContext,
  chosen: string | null | undefined,
  opts?: { splitPayment?: boolean },
) {
  const hit = chosen ? ctx.series.find(x => seriesKeyOf(x.pattern) === seriesKeyOf(chosen)) : null
  const s =
    opts?.splitPayment === undefined
      ? (hit ?? ctx.series[0])
      : (seriesForSplitPayment(ctx.series, hit?.pattern ?? null, opts.splitPayment) ?? ctx.series[0])
  return { pattern: s.pattern, reset: s.reset, key: counterKey(s.pattern, ctx.main.pattern) }
}

export async function seriesOptions(
  companyId: string,
  issueDate: string,
  ctx?: NumberingContext,
): Promise<SeriesOption[]> {
  const c = ctx ?? (await numberingContext(companyId))
  const supabase = createServiceRoleClient()
  return Promise.all(
    c.series.map(async x => ({
      pattern: x.pattern,
      reset: x.reset,
      main: x.main,
      next: await previewNextNumber(
        supabase,
        companyId,
        x.pattern,
        x.reset,
        issueDate,
        counterKey(x.pattern, c.main.pattern),
      ),
      last: x.detected?.last_full_number ?? null,
      count: x.detected?.sample_size ?? 0,
    })),
  )
}

/** Seria ostatniej faktury dla tego nabywcy (z aplikacji albo z KSeF), jeśli to jedna z serii firmy. */
export async function suggestedSeries(
  companyId: string,
  buyerNip: string | null | undefined,
  ctx?: NumberingContext,
): Promise<string | null> {
  const nip = cleanNip(buyerNip)
  if (!hasTaxIdLength(nip)) return null
  const c = ctx ?? (await numberingContext(companyId))
  const supabase = createServiceRoleClient()
  const [{ data: app }, { data: ksef }] = await Promise.all([
    supabase
      .from('sales_invoices')
      .select('number, number_pattern, issue_date, kind')
      .eq('company_id', companyId)
      .eq('buyer_nip', nip)
      .eq('status', 'issued')
      .not('number', 'is', null)
      .order('issue_date', { ascending: false })
      .limit(5),
    supabase
      .from('ksef_imported_invoices')
      .select('invoice_number, issue_date')
      .eq('company_id', companyId)
      .eq('subject_type', 'Subject1')
      .eq('buyer_nip', nip)
      .order('issue_date', { ascending: false })
      .limit(5),
  ])
  const candidates = [
    ...(app ?? [])
      .filter(r => !isCorrectionKind(r.kind) && r.kind !== 'PRO')
      .map(r => ({
        date: r.issue_date as string,
        pattern: (r.number_pattern as string | null) ?? patternOfNumber(r.number, r.issue_date),
      })),
    ...(ksef ?? []).map(r => ({
      date: r.issue_date as string,
      pattern: r.invoice_number ? patternOfNumber(r.invoice_number, r.issue_date) : null,
    })),
  ]
    .filter(r => r.pattern && c.series.some(x => seriesKeyOf(x.pattern) === seriesKeyOf(r.pattern!)))
    .sort((a, b) => b.date.localeCompare(a.date))
  const hit = candidates[0]?.pattern
  return hit ? c.series.find(x => seriesKeyOf(x.pattern) === seriesKeyOf(hit))!.pattern : null
}

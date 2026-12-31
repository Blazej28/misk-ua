import { assertRead } from '@/lib/db-missing'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { isMissingTable } from '@/lib/db-missing'
import { loadAssets } from '@/lib/assets/server'
import { buildJpkKrPd, missingSettings, type JpkKrAccount, type JpkKrAdjustment, type JpkKrSettings } from './jpk-kr-pd'
import { buildJpkStKr } from './jpk-st-kr'
import { JPK_SETTING_KEYS, loadJpkSettings } from './jpk-settings-server'
import { loadEntries } from './entries-server'
import { depreciationCitAdjustments } from './depreciation-cit'
import { allRows } from '@/lib/supabase/fetch-all'

/** Generowanie plików JPK_KR_PD i JPK_ST_KR po stronie serwera (pobranie i wysyłka do MF). */

export async function loadAccountsFull(
  companyId: string,
): Promise<{ accounts: JpkKrAccount[]; markersReady: boolean }> {
  const supabase = createServiceRoleClient()
  const full = await allRows(
    supabase
      .from('gl_accounts')
      .select(
        'number, name, type, bs_position, bs_position_credit, pl_position, tax_flag, jpk_marker, jpk_marker2, jpk_pd',
      )
      .eq('company_id', companyId)
      .order('number'),
  )
  if (!full.error) return { accounts: (full.data ?? []) as JpkKrAccount[], markersReady: true }
  const basic = await allRows(
    supabase
      .from('gl_accounts')
      .select('number, name, type, bs_position, bs_position_credit, pl_position')
      .eq('company_id', companyId)
      .order('number'),
  )
  if (isMissingTable(basic.error)) return { accounts: [], markersReady: false }
  if (basic.error) throw new Error(basic.error.message)
  return { accounts: (basic.data ?? []) as JpkKrAccount[], markersReady: false }
}

/** Dane firmy do JPK; pola z formularza (niezapisane) mają pierwszeństwo. */
export async function jpkContext(companyId: string, year: number, fromForm?: Record<string, unknown>) {
  const ctx = await loadJpkSettings(companyId, year)
  const settings = { ...ctx.settings } as JpkKrSettings
  for (const k of JPK_SETTING_KEYS)
    if (typeof fromForm?.[k] === 'string' && fromForm[k])
      (settings as unknown as Record<string, string>)[k] = String(fromForm[k]).trim().slice(0, 80)
  const { data: fy } = await createServiceRoleClient()
    .from('gl_fiscal_years')
    .select('start_date, end_date')
    .eq('company_id', companyId)
    .eq('year', year)
    .maybeSingle()
  return {
    ...ctx,
    settings,
    missing: missingSettings(settings, ctx.subject),
    fiscalFrom: fy?.start_date ?? undefined,
    fiscalTo: fy?.end_date ?? undefined,
  }
}

export interface JpkFile {
  xml: string
  fileName: string
  warnings: string[]
  summary: string
}

export async function generateKrPd(
  companyId: string,
  year: number,
  purpose: 1 | 2,
  fromForm?: Record<string, unknown>,
): Promise<JpkFile> {
  const ctx = await jpkContext(companyId, year, fromForm)
  if (ctx.missing.length) throw new Error(`Uzupełnij dane do JPK_KR_PD: ${ctx.missing.join(', ')}.`)
  const supabase = createServiceRoleClient()
  const [{ accounts }, entries, adjRes, auto] = await Promise.all([
    loadAccountsFull(companyId),
    loadEntries(companyId, year),
    supabase.from('cit_adjustments').select('kind, amount').eq('company_id', companyId).eq('year', year),
    depreciationCitAdjustments(companyId, year),
  ])
  assertRead('korekty CIT', adjRes)
  const adj = adjRes.data
  const out = buildJpkKrPd({
    subject: ctx.subject,
    settings: ctx.settings,
    year,
    fiscalFrom: ctx.fiscalFrom,
    fiscalTo: ctx.fiscalTo,
    purpose,
    accounts,
    entries,
    adjustments: [
      ...((adj ?? []) as JpkKrAdjustment[]).map(a => ({ kind: a.kind, amount: Number(a.amount) || 0 })),
      ...auto.map(a => ({ kind: a.kind, amount: a.amount })),
    ],
  })
  const nip = ctx.subject.nip.replace(/\D/g, '')
  return {
    xml: out.xml,
    fileName: `JPK_KR_PD-${nip}-${year}${purpose === 2 ? '-korekta' : ''}.xml`,
    warnings: out.warnings,
    summary: `${out.entries};${out.lines};${out.accounts}`,
  }
}

export async function generateStKr(
  companyId: string,
  year: number,
  purpose: 1 | 2,
  fromForm?: Record<string, unknown>,
): Promise<JpkFile & { rows: ReturnType<typeof buildJpkStKr>['rows'] }> {
  const ctx = await jpkContext(companyId, year, fromForm)
  if (ctx.missing.length)
    throw new Error(`Uzupełnij dane do JPK_ST_KR (te same co do JPK_KR_PD): ${ctx.missing.join(', ')}.`)
  const { assets } = await loadAssets(companyId)
  const out = buildJpkStKr({
    subject: ctx.subject,
    settings: ctx.settings,
    year,
    fiscalFrom: ctx.fiscalFrom,
    fiscalTo: ctx.fiscalTo,
    purpose,
    assets,
  })
  if (!out.rows.length)
    throw new Error(
      `W ewidencji nie ma środków trwałych ani WNiP w roku ${year}. Plik JPK_ST_KR musi mieć co najmniej jeden składnik.`,
    )
  const nip = ctx.subject.nip.replace(/\D/g, '')
  return {
    xml: out.xml,
    fileName: `JPK_ST_KR-${nip}-${year}${purpose === 2 ? '-korekta' : ''}.xml`,
    warnings: out.warnings,
    summary: String(out.rows.length),
    rows: out.rows,
  }
}

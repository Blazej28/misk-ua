import { createServiceRoleClient } from '@/lib/supabase/server'
import { buildKpirBook } from '@/lib/kpir/book'
import { socialZus, zusParams, type ZusVariant } from '@/lib/settlement/zus'
import { compareTaxForms, type CompareResult } from '@/lib/tax-form-compare'
import { compareWithSoleZoo, type SoleZooCompare } from '@/lib/tax-form-sole-zoo'
import { accountingScope, isLegalForm, normalizeTaxForm, ryczaltRateHint, type CompanyTaxForm } from '@/lib/tax-forms'

const EUR_RATE = Number(process.env.TAX_EUR_RATE) || 4.25

export interface AnalysisCompany {
  id: string
  name: string
  legal_form: string | null
  tax_form: string | null
  ryczalt_rate: number | string | null
  accounting_records: string | null
  pkd_main: string | null
  pkd_codes?: unknown
  ip_box: boolean | null
  vat_payer: boolean | null
}

export interface AnalysisOverrides {
  revenue?: number | null
  costs?: number | null
  social?: number | null
  ryczaltRate?: number | null
  ipBoxShare?: number | null
}

export interface AnalysisMeta {
  company: { id: string; name: string; legalForm: string | null; taxForm: CompanyTaxForm; pkd: string | null }
  dataSource: { months: number; revenue12: number; costs12: number }
  ryczaltHint: { rate: number; reason: string } | null
  /** JDG: porównanie z jednoosobową spółką z o.o.; null dla innych form i bez przychodu */
  soleZoo: SoleZooCompare | null
}

export interface CompanyAnalysis extends AnalysisMeta {
  raw: AnalysisCompany
  result: CompareResult
}

/**
 * Porównanie form opodatkowania dla firmy na danych z ostatnich 12 pełnych miesięcy księgi (przychody i koszty
 * z faktur, dokumentów, płac, amortyzacji); kwoty może nadpisać księgowa (np. prognoza na przyszły rok).
 * Używa tego okno „Najlepsza forma opodatkowania”, przegląd wszystkich klientów i narzędzie MiSKi.
 * null = firmy nie ma.
 */
export async function analyzeCompanyTaxForm(
  companyId: string,
  o: AnalysisOverrides = {},
  now = new Date(),
): Promise<CompanyAnalysis | null> {
  const supabase = createServiceRoleClient()
  const { data: company, error } = await supabase
    .from('companies')
    .select('id, name, legal_form, tax_form, ryczalt_rate, accounting_records, pkd_main, pkd_codes, ip_box, vat_payer')
    .eq('id', companyId)
    .maybeSingle()
  if (error || !company) return null

  const y = now.getFullYear()
  const m = now.getMonth() + 1 // bieżący miesiąc (niepełny)
  let revenue12 = 0
  let costs12 = 0
  let monthsWithData = 0
  let zusVariant: ZusVariant = 'duzy'
  let zusSickness = false
  let zusBase: number | null = null
  try {
    const [prev, cur] = await Promise.all([buildKpirBook(companyId, y - 1), buildKpirBook(companyId, y)])
    for (const mm of prev.months) {
      if (mm.month >= m) {
        revenue12 += mm.revenue
        costs12 += mm.costs
        if (mm.revenue || mm.costs) monthsWithData++
      }
    }
    for (const mm of cur.months) {
      if (mm.month < m) {
        revenue12 += mm.revenue
        costs12 += mm.costs
        if (mm.revenue || mm.costs) monthsWithData++
      }
    }
    zusVariant = (cur.settings.zus_variant as ZusVariant) || 'duzy'
    zusSickness = !!cur.settings.zus_sickness
    zusBase = cur.settings.zus_base_override
  } catch (e) {
    console.error('[tax-form-analysis] book error', e instanceof Error ? e.message : e)
  }

  const legal = isLegalForm(company.legal_form) ? company.legal_form : null
  const scope = accountingScope(company)
  const hint = ryczaltRateHint(company.pkd_main, y)
  const ownerZus = socialZus({ variant: zusVariant, sickness: zusSickness, baseOverride: zusBase }, zusParams(y))
  const defaultSocial = scope.cit ? 0 : ownerZus.social * 12

  const ryczaltRate =
    o.ryczaltRate ?? (company.ryczalt_rate != null ? Number(company.ryczalt_rate) : (hint?.rate ?? null))
  const result = compareTaxForms({
    year: y,
    legalForm: legal,
    revenue: Math.max(0, o.revenue ?? Math.round(revenue12)),
    costs: Math.max(0, o.costs ?? Math.round(costs12)),
    social: Math.max(0, o.social ?? Math.round(defaultSocial)),
    laborFund: scope.cit || o.social != null ? 0 : ownerZus.fp * 12,
    ryczaltRate,
    ryczaltOver100k: hint && ryczaltRate === hint.rate ? hint.over100k : null,
    ipBoxShare: Math.min(1, Math.max(0, o.ipBoxShare ?? (company.ip_box ? 1 : 0))),
    eurRate: EUR_RATE,
  })

  return {
    raw: company as AnalysisCompany,
    company: {
      id: company.id,
      name: company.name,
      legalForm: legal,
      taxForm: normalizeTaxForm(company.tax_form),
      pkd: company.pkd_main ?? null,
    },
    dataSource: { months: monthsWithData, revenue12: Math.round(revenue12), costs12: Math.round(costs12) },
    ryczaltHint: hint,
    // Bez składek społecznych (np. etat z pensją co najmniej minimalną) – także jako wspólnik spółki
    soleZoo: compareWithSoleZoo(result, {
      socialExempt: zusVariant === 'brak' || (o.social === 0 && zusVariant !== 'ulga_na_start'),
    }),
    result,
  }
}

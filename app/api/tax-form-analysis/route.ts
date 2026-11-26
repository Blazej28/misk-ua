import { NextRequest, NextResponse } from 'next/server'
import { generateText } from '@/lib/ai/private'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireCompanyAccess } from '@/lib/auth/company-access'
import { buildKpirBook } from '@/lib/kpir/book'
import { socialZus, type ZusVariant } from '@/lib/settlement/zus'
import { compareTaxForms, type CompareResult } from '@/lib/tax-form-compare'
import {
  COMPANY_TAX_FORM_LABELS,
  LEGAL_FORM_LABELS,
  accountingScope,
  isLegalForm,
  normalizeTaxForm,
  ryczaltRateHint,
} from '@/lib/tax-forms'
import { recordAiTokens } from '@/lib/billing/usage'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

const MODEL = process.env.TAX_ADVISOR_MODEL || 'anthropic/claude-sonnet-5.5'
const EUR_RATE = Number(process.env.TAX_EUR_RATE) || 4.25

const num = (v: unknown): number | null => {
  if (v === null || v === undefined || v === '') return null
  const n = Number(v)
  return Number.isFinite(n) ? n : null
}

/**
 * POST /api/tax-form-analysis { companyId, revenue?, costs?, social?, ryczaltRate?, ipBoxShare?, notes?, withAi? }
 * Porównanie form opodatkowania dla firmy: dane z ostatnich 12 pełnych miesięcy (księga z faktur i dokumentów),
 * które księgowa może poprawić (np. prognoza na przyszły rok), i opcjonalnie komentarz AI.
 */
export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => ({}))
  const companyId = typeof body.companyId === 'string' ? body.companyId : null
  const g = await requireCompanyAccess(companyId, { permission: 'finance' })
  if (g.error) return g.error

  const supabase = createServiceRoleClient()
  const { data: company, error } = await supabase
    .from('companies')
    .select('id, name, legal_form, tax_form, ryczalt_rate, accounting_records, pkd_main, pkd_codes, ip_box, vat_payer')
    .eq('id', companyId!)
    .maybeSingle()
  if (error || !company) return NextResponse.json({ error: 'Nie znaleziono firmy' }, { status: 404 })

  // Ostatnie 12 pełnych miesięcy z księgi (przychody i koszty z faktur, dokumentów, płac, amortyzacji)
  const now = new Date()
  const y = now.getFullYear()
  const m = now.getMonth() + 1 // bieżący miesiąc (niepełny)
  let revenue12 = 0
  let costs12 = 0
  let monthsWithData = 0
  let zusVariant: ZusVariant = 'duzy'
  let zusSickness = false
  let zusBase: number | null = null
  try {
    const [prev, cur] = await Promise.all([buildKpirBook(companyId!, y - 1), buildKpirBook(companyId!, y)])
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
  const hint = ryczaltRateHint(company.pkd_main)
  const defaultSocial = scope.cit ? 0 : socialZus({ variant: zusVariant, sickness: zusSickness, baseOverride: zusBase }).social * 12

  const input = {
    year: y,
    legalForm: legal,
    revenue: Math.max(0, num(body.revenue) ?? Math.round(revenue12)),
    costs: Math.max(0, num(body.costs) ?? Math.round(costs12)),
    social: Math.max(0, num(body.social) ?? Math.round(defaultSocial)),
    ryczaltRate: num(body.ryczaltRate) ?? (company.ryczalt_rate != null ? Number(company.ryczalt_rate) : hint?.rate ?? null),
    ipBoxShare: Math.min(1, Math.max(0, num(body.ipBoxShare) ?? (company.ip_box ? 1 : 0))),
    eurRate: EUR_RATE,
  }
  const result = compareTaxForms(input)

  const meta = {
    company: { id: company.id, name: company.name, legalForm: legal, taxForm: normalizeTaxForm(company.tax_form), pkd: company.pkd_main ?? null },
    dataSource: { months: monthsWithData, revenue12: Math.round(revenue12), costs12: Math.round(costs12) },
    ryczaltHint: hint,
  }

  let ai: string | null = null
  let aiError: string | null = null
  if (body.withAi === true) {
    try {
      const notes = typeof body.notes === 'string' ? body.notes.slice(0, 2000) : ''
      const { text, usage } = await generateText({
        model: MODEL,
        abortSignal: AbortSignal.timeout(50_000),
        maxOutputTokens: 1500,
        system: SYSTEM,
        prompt: buildPrompt(company, result, meta, notes),
      })
      ai = text.trim()
      await recordAiTokens({ companyId, userId: g.access.user.id, source: 'tax_form_analysis', model: MODEL, usage })
    } catch (e) {
      console.error('[tax-form-analysis] AI error', e instanceof Error ? e.message : e)
      aiError = 'Nie udało się przygotować analizy AI. Spróbuj ponownie za chwilę.'
    }
  }

  return NextResponse.json({ ...meta, result, ai, aiError }, { headers: { 'Cache-Control': 'no-store' } })
}

const SYSTEM = `Jesteś doświadczonym polskim doradcą podatkowym. Pomagasz księgowej wybrać najkorzystniejszą formę opodatkowania dla klienta.
Piszesz po polsku, zwięźle i konkretnie, dla księgowej (fachowo, bez lania wody). Nie używaj tabel.
Opierasz się na wyliczeniach, które dostajesz (są orientacyjne, roczne). Nie wymyślaj liczb, których nie ma w danych.
Uwzględnij: formę prawną, PKD i stawkę ryczałtu (stawkę wyznacza faktyczny rodzaj usług wg PKWiU), poziom kosztów,
składkę zdrowotną, ulgi dostępne tylko na skali (wspólne rozliczenie z małżonkiem, ulga na dzieci), limity (ryczałt 2 mln EUR,
mały podatnik CIT 2 mln EUR), terminy zmiany formy (oświadczenie do 20. dnia miesiąca po pierwszym przychodzie w roku, zwykle do 20 lutego;
estoński CIT – zawiadomienie do końca pierwszego miesiąca roku podatkowego) i warunki estońskiego CIT.
Dla JDG możesz krótko wspomnieć, czy przy tych liczbach warto rozważyć spółkę z o.o. (bez przesady, to duża zmiana).
Format odpowiedzi:
1. Rekomendacja (1–2 zdania, nazwij formę i orientacyjną roczną różnicę w zł).
2. Dlaczego (3–5 punktów).
3. Na co uważać (2–4 punkty, ryzyka i warunki).
4. Co sprawdzić u klienta (2–4 pytania, których brakuje do pewnej decyzji).
Na końcu jedno zdanie, że to analiza pomocnicza, a decyzję podejmuje księgowa z klientem.`

function buildPrompt(
  company: { name: string; pkd_codes?: unknown; legal_form: string | null; tax_form: string | null; ryczalt_rate: number | string | null; pkd_main: string | null; ip_box: boolean | null; vat_payer: boolean | null },
  result: CompareResult,
  meta: { dataSource: { months: number }; ryczaltHint: { rate: number; reason: string } | null },
  notes: string,
): string {
  const zl = (n: number) => `${Math.round(n).toLocaleString('pl-PL')} zł`
  const lines = [
    `Firma: ${company.name}`,
    `Forma prawna: ${company.legal_form && company.legal_form in LEGAL_FORM_LABELS ? LEGAL_FORM_LABELS[company.legal_form as keyof typeof LEGAL_FORM_LABELS] : 'nie ustawiono'}`,
    `Obecna forma opodatkowania: ${COMPANY_TAX_FORM_LABELS[normalizeTaxForm(company.tax_form)]}${company.ryczalt_rate != null ? ` (stawka ${company.ryczalt_rate}%)` : ''}`,
    `Główne PKD: ${company.pkd_main ?? 'brak'}${meta.ryczaltHint ? ` – podpowiedź stawki ryczałtu ${meta.ryczaltHint.rate}% (${meta.ryczaltHint.reason})` : ''}`,
    `Wszystkie PKD z rejestru: ${Array.isArray(company.pkd_codes) && company.pkd_codes.length ? (company.pkd_codes as { code: string; name: string | null }[]).map(k => k.name ? `${k.code} (${k.name})` : k.code).join('; ') : 'brak'}`,
    `Czynny VAT: ${company.vat_payer ? 'tak' : 'nie'}; IP Box zaznaczony: ${company.ip_box ? 'tak' : 'nie'}`,
    `Dane: ${meta.dataSource.months} z 12 ostatnich miesięcy ma zapisy w księdze; księgowa mogła poprawić kwoty.`,
    '',
    `Roczny przychód: ${zl(result.input.revenue)}, koszty: ${zl(result.input.costs)}, dochód: ${zl(result.income)}, składki społeczne ZUS: ${zl(result.input.social)}.`,
    '',
    'Wyliczenia (podatek dochodowy / zdrowotna / podatek od dywidendy / razem / zostaje na rękę):',
    ...result.options.map(o =>
      `- ${o.label}${o.available ? '' : ' [NIEDOSTĘPNA]'}: ${zl(o.incomeTax)} / ${zl(o.health)} / ${zl(o.dividendTax)} / razem ${zl(o.total)} / na rękę ${zl(o.net)}${o.note ? ` (${o.note})` : ''}`,
    ),
    `Najniższe obciążenie wg wyliczeń: ${result.options.find(o => o.key === result.best)?.label ?? 'brak'}`,
  ]
  if (notes) lines.push('', `Uwagi księgowej: ${notes}`)
  return lines.join('\n')
}

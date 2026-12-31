import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { bankVisibility, withoutBalance } from '@/lib/bank/accountant-visibility'
import { canSeeBankBalance, guardCompany, dbError } from '@/lib/invoicing/api-guard'
import { isTeamAdminRole } from '@/lib/team'
import { isAccountantFor } from '@/lib/tax/access'
import {
  DEFAULT_CORRECTION_PATTERN,
  DEFAULT_NUMBER_PATTERN,
  formatInvoiceNumber,
  validateNumberPattern,
  numberPeriod,
  type NumberReset,
} from '@/lib/invoicing/numbering'
import { normalizeBdo } from '@/lib/invoicing/bdo'
import { cleanInvoiceLanguage } from '@/lib/invoicing/bilingual'
import { detectFromKsef, previewNextNumber, usedSeqFloor } from '@/lib/invoicing/ksef-numbering'
import { numberingContext, seriesOptions } from '@/lib/invoicing/number-series'
import { todayInCountry } from '@/lib/today'

export const dynamic = 'force-dynamic'

const DEFAULTS = {
  number_pattern: DEFAULT_NUMBER_PATTERN,
  number_reset: 'monthly' as NumberReset,
  correction_pattern: DEFAULT_CORRECTION_PATTERN,
  default_payment_days: 14,
  default_payment_method: 'transfer',
  default_place_of_issue: null as string | null,
  default_calc_from: 'net',
  default_notes: null as string | null,
  seller_email: null as string | null,
  seller_phone: null as string | null,
  seller_country: 'UA',
  bdo_number: null as string | null,
  eori_number: null as string | null,
  invoice_language: 'pl' as string,
}

/** GET /api/invoicing/settings?company_id=… — ustawienia, konta bankowe i dane sprzedawcy. */
export async function GET(request: NextRequest) {
  const companyId = request.nextUrl.searchParams.get('company_id')
  const g = await guardCompany(companyId)
  if (g.error) return g.error
  const supabase = createServiceRoleClient()

  const [settings, accounts, company, lastPlace] = await Promise.all([
    supabase.from('invoice_settings').select('*').eq('company_id', companyId!).maybeSingle(),
    supabase
      .from('company_bank_accounts')
      .select('*')
      .eq('company_id', companyId!)
      .order('is_default', { ascending: false })
      .order('created_at'),
    supabase.from('companies').select('*').eq('id', companyId!).maybeSingle(),
    // Miejsce wystawienia z ostatnio zapisanej faktury — podpowiedź dla nowej faktury
    supabase
      .from('sales_invoices')
      .select('place_of_issue')
      .eq('company_id', companyId!)
      .not('place_of_issue', 'is', null)
      .neq('place_of_issue', '')
      .order('updated_at', { ascending: false })
      .limit(1)
      .maybeSingle(),
  ])
  if (settings.error) return dbError(settings.error.message)
  if (accounts.error) return dbError(accounts.error.message)
  // Rachunki oznaczone „to nie jest rachunek firmy” nie trafiają na faktury ani do wyboru
  // Salda tylko dla osoby z uprawnieniem „Stan konta” i tylko z rachunków, które księgowa może widzieć (audyt P1-02)
  const [vis, balances] = await Promise.all([bankVisibility(companyId!, g.access), canSeeBankBalance(companyId)])
  const bankAccounts = (accounts.data ?? [])
    .filter((a: { status?: string }) => a.status !== 'rejected')
    .map(a => (balances && vis.sees(a.id) ? a : withoutBalance(a)))

  const today = todayInCountry()
  // Wzór wykryty z faktur sprzedaży w KSeF — domyślny, dopóki ustawienia nie są zapisane
  const [detected, ctx] = await Promise.all([detectFromKsef(supabase, companyId!), numberingContext(companyId!)])
  const base = {
    ...DEFAULTS,
    ...(detected ? { number_pattern: ctx.main.pattern, number_reset: ctx.main.reset } : {}),
    // Seria korekt z historii (np. FKK/…), dopóki ustawienia nie są zapisane
    correction_pattern: ctx.correction,
  }
  const { logo_data: _logo, ...savedSettings } = (settings.data ?? {}) as Record<string, unknown>
  void _logo
  const s = { ...base, ...savedSettings, company_id: companyId } as typeof base & Record<string, unknown>
  const reset = s.number_reset as NumberReset
  const nextNumber = await previewNextNumber(supabase, companyId!, s.number_pattern, reset, today)
  const lastUsed = await usedSeqFloor(supabase, companyId!, s.number_pattern, reset, today, 'VAT')
  const c = (company.data ?? {}) as Record<string, unknown>
  const series = await seriesOptions(companyId!, today, ctx).catch(() => [])
  return NextResponse.json({
    series,
    settings: s,
    preview: formatInvoiceNumber(s.number_pattern, 1, today),
    detected,
    last_place_of_issue: (lastPlace.data?.place_of_issue as string | undefined) ?? null,
    next_number: nextNumber,
    last_used_number: lastUsed,
    bank_accounts: bankAccounts,
    company: {
      id: c.id,
      name: c.name,
      nip: c.nip,
      street: c.street ?? null,
      address: c.address ?? null,
      postal_code: c.postal_code ?? null,
      city: c.city ?? null,
      vat_payer: c.vat_payer ?? null,
      invoicing_mode: c.invoicing_mode ?? null,
    },
    saved: !!settings.data,
  })
}

/** PUT /api/invoicing/settings — zapis ustawień (body: { company_id, ...pola }). */
export async function PUT(request: NextRequest) {
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const companyId = body.company_id as string | undefined
  const g = await guardCompany(companyId, 'invoices', undefined, undefined, true)
  if (g.error) return g.error

  const reset = (
    ['monthly', 'yearly', 'never'].includes(String(body.number_reset)) ? body.number_reset : 'monthly'
  ) as NumberReset
  const pattern = String(body.number_pattern ?? DEFAULT_NUMBER_PATTERN).trim()
  const corr = String(body.correction_pattern ?? DEFAULT_CORRECTION_PATTERN).trim()
  const err = validateNumberPattern(pattern, reset) ?? validateNumberPattern(corr, reset)
  if (err) return NextResponse.json({ error: err }, { status: 400 })
  if (pattern === corr) {
    return NextResponse.json(
      { error: 'Wzór korekt musi różnić się od wzoru faktur (np. przedrostkiem KOR/).' },
      { status: 400 },
    )
  }

  // Numeracja faktur (wzory, reset, ostatni numer) wpływa na ciągłość numerów: zmienia ją właściciel, administrator
  // albo księgowa – samo uprawnienie „Faktury” wystarcza do pozostałych ustawień (audyt A2-07)
  if (!g.access.isSuperAdmin && !isTeamAdminRole(g.access.role) && !isAccountantFor(g.access)) {
    const { data: cur } = await createServiceRoleClient()
      .from('invoice_settings')
      .select('number_pattern, number_reset, correction_pattern')
      .eq('company_id', companyId!)
      .maybeSingle()
    const was = {
      number_pattern: cur?.number_pattern ?? DEFAULTS.number_pattern,
      number_reset: cur?.number_reset ?? DEFAULTS.number_reset,
      correction_pattern: cur?.correction_pattern ?? DEFAULTS.correction_pattern,
    }
    const lastSet =
      body.last_used_number !== undefined && body.last_used_number !== null && body.last_used_number !== ''
    if (lastSet || pattern !== was.number_pattern || reset !== was.number_reset || corr !== was.correction_pattern)
      return NextResponse.json(
        { error: 'Numerację faktur zmienia właściciel, administrator firmy albo księgowa.' },
        { status: 403 },
      )
  }

  const bdo = normalizeBdo(body.bdo_number)
  if (bdo.error) return NextResponse.json({ error: bdo.error }, { status: 400 })

  const days = Math.round(Number(body.default_payment_days ?? 14))
  const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null)
  const row = {
    company_id: companyId,
    number_pattern: pattern,
    number_reset: reset,
    correction_pattern: corr,
    default_payment_days: Number.isFinite(days) ? Math.min(Math.max(days, 0), 365) : 14,
    default_payment_method: ['transfer', 'cash', 'card', 'compensation', 'other'].includes(
      String(body.default_payment_method),
    )
      ? String(body.default_payment_method)
      : 'transfer',
    default_place_of_issue: str(body.default_place_of_issue),
    default_calc_from: body.default_calc_from === 'gross' ? 'gross' : 'net',
    default_notes: str(body.default_notes),
    seller_email: str(body.seller_email),
    seller_phone: str(body.seller_phone),
    seller_country: (str(body.seller_country) ?? 'UA').toUpperCase().slice(0, 2),
    bdo_number: bdo.value,
    eori_number: str(body.eori_number)?.toUpperCase().replace(/\s+/g, '').slice(0, 17) ?? null,
    invoice_language: cleanInvoiceLanguage(body.invoice_language),
    updated_at: new Date().toISOString(),
  }
  const supabase = createServiceRoleClient()
  const { data, error } = await supabase
    .from('invoice_settings')
    .upsert(row, { onConflict: 'company_id' })
    .select()
    .single()
  if (error) return dbError(error.message)

  // Ręczna korekta: ostatni wykorzystany numer w bieżącym okresie (następna faktura dostanie +1)
  const lastNumber = body.last_used_number
  if (lastNumber !== undefined && lastNumber !== null && lastNumber !== '') {
    const n = Math.floor(Number(lastNumber))
    if (!Number.isFinite(n) || n < 0 || n > 9999999) {
      return NextResponse.json({ error: 'Ostatni numer musi być liczbą całkowitą ≥ 0.' }, { status: 400 })
    }
    const today = todayInCountry()
    const { error: cErr } = await supabase.from('invoice_counters').upsert(
      {
        company_id: companyId,
        series: 'VAT',
        period: numberPeriod(today, reset),
        last_number: n,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'company_id,series,period' },
    )
    if (cErr) return dbError(cErr.message)
  }
  return NextResponse.json({ settings: data })
}

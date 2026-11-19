import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { guardCompany, dbError } from '@/lib/invoicing/api-guard'
import {
  DEFAULT_CORRECTION_PATTERN,
  DEFAULT_NUMBER_PATTERN,
  formatInvoiceNumber,
  validateNumberPattern,
  type NumberReset,
} from '@/lib/invoicing/numbering'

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
  seller_country: 'PL',
}

/** GET /api/invoicing/settings?company_id=… — ustawienia, konta bankowe i dane sprzedawcy. */
export async function GET(request: NextRequest) {
  const companyId = request.nextUrl.searchParams.get('company_id')
  const g = await guardCompany(companyId)
  if (g.error) return g.error
  const supabase = createServiceRoleClient()

  const [settings, accounts, company] = await Promise.all([
    supabase.from('invoice_settings').select('*').eq('company_id', companyId!).maybeSingle(),
    supabase
      .from('company_bank_accounts')
      .select('*')
      .eq('company_id', companyId!)
      .order('is_default', { ascending: false })
      .order('created_at'),
    supabase.from('companies').select('*').eq('id', companyId!).maybeSingle(),
  ])
  if (settings.error) return dbError(settings.error.message)
  if (accounts.error) return dbError(accounts.error.message)

  const s = { ...DEFAULTS, ...(settings.data ?? {}), company_id: companyId }
  const today = new Date().toISOString().slice(0, 10)
  const c = (company.data ?? {}) as Record<string, unknown>
  return NextResponse.json({
    settings: s,
    preview: formatInvoiceNumber(s.number_pattern, 1, today),
    bank_accounts: accounts.data ?? [],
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
  const g = await guardCompany(companyId)
  if (g.error) return g.error

  const reset = (['monthly', 'yearly', 'never'].includes(String(body.number_reset))
    ? body.number_reset
    : 'monthly') as NumberReset
  const pattern = String(body.number_pattern ?? DEFAULT_NUMBER_PATTERN).trim()
  const corr = String(body.correction_pattern ?? DEFAULT_CORRECTION_PATTERN).trim()
  const err = validateNumberPattern(pattern, reset) ?? validateNumberPattern(corr, reset)
  if (err) return NextResponse.json({ error: err }, { status: 400 })
  if (pattern === corr) {
    return NextResponse.json({ error: 'Wzór korekt musi różnić się od wzoru faktur (np. przedrostkiem KOR/).' }, { status: 400 })
  }

  const days = Math.round(Number(body.default_payment_days ?? 14))
  const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null)
  const row = {
    company_id: companyId,
    number_pattern: pattern,
    number_reset: reset,
    correction_pattern: corr,
    default_payment_days: Number.isFinite(days) ? Math.min(Math.max(days, 0), 365) : 14,
    default_payment_method: ['transfer', 'cash', 'card', 'compensation', 'other'].includes(String(body.default_payment_method))
      ? String(body.default_payment_method)
      : 'transfer',
    default_place_of_issue: str(body.default_place_of_issue),
    default_calc_from: body.default_calc_from === 'gross' ? 'gross' : 'net',
    default_notes: str(body.default_notes),
    seller_email: str(body.seller_email),
    seller_phone: str(body.seller_phone),
    seller_country: (str(body.seller_country) ?? 'PL').toUpperCase().slice(0, 2),
    updated_at: new Date().toISOString(),
  }
  const supabase = createServiceRoleClient()
  const { data, error } = await supabase.from('invoice_settings').upsert(row, { onConflict: 'company_id' }).select().single()
  if (error) return dbError(error.message)
  return NextResponse.json({ settings: data })
}

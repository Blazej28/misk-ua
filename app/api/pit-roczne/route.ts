import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { jsonError, requireCompanyAccess } from '@/lib/auth/company-access'
import { ANNUAL_PIT_DENIED, canSeeAnnualPit, isAccountantFor } from '@/lib/tax/access'
import { isMissingTable } from '@/lib/db-missing'
import { buildKpirBook } from '@/lib/kpir/book'
import { computePitYear } from '@/lib/kpir/settlement'
import { annualHealth, computeAnnual, type AnnualFiling, type AnnualForm, type AnnualInput } from '@/lib/pit/annual'
import { RYCZALT_RELATED_FROM_YEAR } from '@/lib/ryczalt/pkt4'
import { safeErrorStatus, safeErrorText } from '@/lib/security/safe-error'
import { annualIsFiled } from '@/lib/edeklaracje/annual-server'
import { loadJpkSettings } from '@/lib/gl/jpk-settings-server'
import { round2 } from '@/lib/utils'

export const maxDuration = 60
export const dynamic = 'force-dynamic'

const FORMS: AnnualForm[] = ['PIT-36', 'PIT-36L', 'PIT-28', 'PIT-37', 'PIT-38']
const MISSING_SQL = 'Najpierw uruchom skrypt SQL 043-zeznania-roczne.sql w Supabase.'

/**
 * GET /api/pit-roczne?company_id&year
 * Zapisane zeznania firmy (klienta) za rok i dane z działalności do podstawienia (KPiR / ewidencja,
 * składki, zaliczki należne), plus roczne rozliczenie składki zdrowotnej.
 */
export async function GET(request: NextRequest) {
  const sp = request.nextUrl.searchParams
  const companyId = sp.get('company_id')
  const year = Number(sp.get('year') ?? new Date().getFullYear() - 1)
  const g = await requireCompanyAccess(companyId, { permission: 'finance' })
  if (g.error) return g.error
  // Zeznanie ma dane rodziny właściciela (PESEL dzieci i małżonka, ulgi na zdrowie) – same „Finanse” nie wystarczą (P3-02)
  if (!canSeeAnnualPit(g.access)) return jsonError(403, ANNUAL_PIT_DENIED)
  if (!Number.isInteger(year) || year < 2020 || year > 2100) return apiError(400, 'invalid_year')
  const supabase = createServiceRoleClient()
  try {
    const [{ data: returns, error }, book, jpk] = await Promise.all([
      supabase.from('tax_returns').select('*').eq('company_id', companyId!).eq('year', year).order('created_at'),
      buildKpirBook(companyId!, year),
      loadJpkSettings(companyId!, year),
    ])
    const pit = computePitYear(book)
    const byRate: Record<string, number> = {}
    for (const m of book.months) for (const [k, v] of Object.entries(m.byRate)) byRate[k] = round2((byRate[k] ?? 0) + v)
    const invStart = book.settings.inventory_start ?? 0
    const invEnd = book.settings.inventory_end ?? 0
    const share = (book.settings.income_share ?? 100) / 100
    const business = {
      revenue: round2(pit.totals.revenue * share),
      costs: round2((pit.totals.costs + invStart - invEnd) * share),
      revenueByRate: Object.fromEntries(Object.entries(byRate).map(([k, v]) => [k, round2(v * share)])),
      social: book.settings.zus_deduct === false ? 0 : pit.totals.socialDeduct,
      health: pit.totals.health,
      advancesPaid: pit.totals.advances,
      lossDeduction: book.settings.loss_deduction ?? 0,
      // ryczałt od 2027 r.: otwarte sprawy w ewidencji (decyzja księgowej, brak stawki) – zeznanie nie powstanie
      rateBlockers: (book.ryczalt?.blockers ?? []).map(b => b.text),
    }
    const suggested: AnnualForm =
      book.company.tax_form === 'liniowy'
        ? 'PIT-36L'
        : book.company.tax_form === 'ryczalt'
          ? 'PIT-28'
          : book.company.tax_form === 'skala'
            ? 'PIT-36'
            : 'PIT-37'
    const health = pit.form
      ? annualHealth(
          pit.form,
          business.revenue - business.costs,
          business.social,
          business.revenue,
          pit.totals.health,
          year,
        )
      : null
    return NextResponse.json(
      {
        ready: !isMissingTable(error),
        returns: returns ?? [],
        business,
        suggested,
        health,
        company: book.company,
        settings: { owner_first_name: book.settings.owner_first_name, owner_last_name: book.settings.owner_last_name },
        filing: suggestedFiling(book, jpk.settings, pit.periods),
        canEdit: isAccountantFor(g.access),
      },
      { headers: { 'Cache-Control': 'no-store' } },
    )
  } catch (e) {
    return NextResponse.json({ error: safeErrorText(e) }, { status: safeErrorStatus(e) })
  }
}

/** Dane do wysyłki podpowiadane z ustawień PIT, adresu firmy i zaliczek z księgi (księgowa je sprawdza). */
function suggestedFiling(
  book: Awaited<ReturnType<typeof buildKpirBook>>,
  a: Awaited<ReturnType<typeof loadJpkSettings>>['settings'],
  periods: ReturnType<typeof computePitYear>['periods'],
): AnnualFiling {
  const s = book.settings
  const advances = Array.from({ length: 12 }, (_, i) => periods.find(p => p.month === i + 1)?.advance ?? 0)
  return {
    firstName: s.owner_first_name ?? '',
    lastName: s.owner_last_name ?? '',
    birthDate: s.owner_birth_date ?? '',
    taxOffice: s.tax_office_code || a.tax_office_code || '',
    address: {
      voivodeship: a.voivodeship ?? '',
      county: a.county ?? '',
      commune: a.commune ?? '',
      street: a.street ?? '',
      houseNo: a.house_no ?? '',
      flatNo: a.flat_no ?? '',
      city: a.city ?? '',
      postalCode: a.postal_code ?? '',
    },
    advancesDue: advances,
    advancesPaid: advances,
    quarterly: s.settlement_period === 'quarterly',
  }
}

/**
 * POST { company_id, action: 'save' | 'delete' | 'status', ... }
 * save: { id?, year, form, taxpayer_name, input } — wynik liczymy na serwerze tym samym silnikiem.
 */
export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => ({}))
  const companyId: string | undefined = body.company_id
  const g = await requireCompanyAccess(companyId, { permission: 'finance', write: true })
  if (g.error) return g.error
  if (!isAccountantFor(g.access)) return NextResponse.json({ error: 'Zeznania przygotowuje księgowa' }, { status: 403 })
  const supabase = createServiceRoleClient()
  const userId = g.access.user.id
  const fail = (err: { code?: string; message?: string } | null) =>
    NextResponse.json(
      { error: isMissingTable(err) ? MISSING_SQL : safeErrorText(err?.message) || 'Nie udało się zapisać' },
      { status: isMissingTable(err) ? 409 : 500 },
    )

  if (body.action === 'save') {
    const form = String(body.form) as AnnualForm
    const year = Number(body.year)
    if (!FORMS.includes(form)) return NextResponse.json({ error: 'Nieznany formularz' }, { status: 400 })
    if (!Number.isInteger(year)) return apiError(400, 'invalid_year')
    let result
    try {
      const input = { ...(body.input as AnnualInput), form, year }
      // PIT-28 od 2027 r.: braki w ewidencji sprawdzamy na serwerze (nie ufamy danym z przeglądarki)
      if (form === 'PIT-28' && year >= RYCZALT_RELATED_FROM_YEAR && input.business) {
        const book = await buildKpirBook(companyId!, year)
        const open = (book.ryczalt?.blockers ?? []).map(b => b.text)
        if (open.length) input.business = { ...input.business, rateBlockers: open }
      }
      result = computeAnnual(input)
    } catch (e) {
      return NextResponse.json({ error: safeErrorText(e) }, { status: 400 })
    }
    const row = {
      company_id: companyId,
      year,
      form,
      taxpayer_name: String(body.taxpayer_name ?? '').trim() || null,
      input: body.input ?? {},
      result,
      updated_by: userId,
      updated_at: new Date().toISOString(),
    }
    const q = body.id
      ? supabase
          .from('tax_returns')
          .update(row)
          .eq('id', String(body.id))
          .eq('company_id', companyId!)
          .select('id')
          .single()
      : supabase
          .from('tax_returns')
          .insert({ ...row, created_by: userId })
          .select('id')
          .single()
    const { data, error } = await q
    if (error) return fail(error)
    return NextResponse.json({ ok: true, id: data.id, result })
  }
  if (body.action === 'status') {
    const status = String(body.status)
    if (!['draft', 'ready', 'sent', 'accepted'].includes(status)) return apiError(400, 'unknown_status')
    const { error } = await supabase
      .from('tax_returns')
      .update({
        status,
        upo_number: String(body.upo_number ?? '').trim() || null,
        sent_at: status === 'sent' || status === 'accepted' ? new Date().toISOString() : null,
        updated_by: userId,
        updated_at: new Date().toISOString(),
      })
      .eq('id', String(body.id ?? ''))
      .eq('company_id', companyId!)
    if (error) return fail(error)
    return NextResponse.json({ ok: true })
  }
  if (body.action === 'delete') {
    try {
      if (await annualIsFiled(supabase, companyId!, String(body.id ?? '')))
        return NextResponse.json(
          { error: 'Tego zeznania nie można usunąć: zostało wysłane do urzędu z programu.' },
          { status: 409 },
        )
    } catch (e) {
      return fail(e as { message?: string })
    }
    const { error } = await supabase
      .from('tax_returns')
      .delete()
      .eq('id', String(body.id ?? ''))
      .eq('company_id', companyId!)
    if (error) return fail(error)
    return NextResponse.json({ ok: true })
  }
  return apiError(400, 'unknown_action')
}

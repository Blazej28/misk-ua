import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { jsonError, requireCompanyAccess } from '@/lib/auth/company-access'
import { isTeamAdminRole } from '@/lib/team'
import { isCompanyAccountantRole } from '@/lib/auth/accountant-hidden'
import { isLegalForm, parseTaxFields, normalizeTaxForm, recordsFor } from '@/lib/tax-forms'
import { currentYearPl, formForYear } from '@/lib/tax-form-years/core'
import { loadTaxFormYears, upsertTaxFormYears } from '@/lib/tax-form-years/server'
import { safeErrorStatus, safeErrorText } from '@/lib/security/safe-error'

export const dynamic = 'force-dynamic'

const MISSING = 'Brak tabeli w bazie. Uruchom skrypt scripts/318-forma-opodatkowania-lata.sql.'

/** Formę w latach zmienia Właściciel, Administrator, księgowa firmy albo superadmin. */
function canEdit(access: { isSuperAdmin: boolean; role: string | null }) {
  return access.isSuperAdmin || isTeamAdminRole(access.role) || isCompanyAccountantRole(access.role)
}

/** Bieżąca forma w danych firmy = forma obowiązująca w tym roku wg historii. */
async function syncCurrent(companyId: string) {
  const { rows } = await loadTaxFormYears(companyId)
  const now = formForYear(rows, currentYearPl())
  if (!now) return
  await createServiceRoleClient()
    .from('companies')
    .update({
      tax_form: now.tax_form,
      accounting_records: now.accounting_records,
      ryczalt_rate: now.ryczalt_rate,
      updated_at: new Date().toISOString(),
    })
    .eq('id', companyId)
}

/** GET ?company_id — historia formy opodatkowania (od roku) i forma bieżąca. */
export async function GET(request: NextRequest) {
  const companyId = request.nextUrl.searchParams.get('company_id')
  const g = await requireCompanyAccess(companyId)
  if (g.error) return g.error
  try {
    const [{ rows, ready }, { data: c }] = await Promise.all([
      loadTaxFormYears(companyId!),
      createServiceRoleClient()
        .from('companies')
        .select('legal_form, tax_form, accounting_records, ryczalt_rate, vat_payer, pkd_main')
        .eq('id', companyId!)
        .maybeSingle(),
    ])
    return NextResponse.json(
      { ready, rows, company: c ?? null, year: currentYearPl(), canEdit: canEdit(g.access) },
      { headers: { 'Cache-Control': 'no-store' } },
    )
  } catch (e) {
    return jsonError(safeErrorStatus(e), safeErrorText(e))
  }
}

/**
 * POST { company_id, year, tax_form, accounting_records, ryczalt_rate, note? } — forma od roku (zapis albo zmiana).
 * DELETE { company_id, year } — usuwa wpis (np. pomyłkowy).
 * Po każdej zmianie bieżąca forma w danych firmy = forma tego roku (menu i moduły dobierają się same).
 */
export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => null)
  const companyId = typeof body?.company_id === 'string' ? body.company_id : null
  const g = await requireCompanyAccess(companyId, { write: true })
  if (g.error) return g.error
  if (!canEdit(g.access)) return jsonError(403, 'Formę opodatkowania zmienia właściciel, administrator albo księgowa')
  const year = Number(body?.year)
  const thisYear = currentYearPl()
  if (!Number.isInteger(year) || year < 2000 || year > thisYear + 1)
    return jsonError(400, `Rok od 2000 do ${thisYear + 1}`)
  const { data: c } = await createServiceRoleClient()
    .from('companies')
    .select('legal_form')
    .eq('id', companyId!)
    .maybeSingle()
  const legal = isLegalForm(c?.legal_form) ? c!.legal_form : null
  const parsed = parseTaxFields({
    legalForm: legal,
    taxForm: body?.tax_form,
    ryczaltRate: body?.ryczalt_rate ?? null,
    accountingRecords: body?.accounting_records ?? null,
  })
  if (parsed.error) return jsonError(400, parsed.error)
  const taxForm = normalizeTaxForm(parsed.fields.tax_form)
  if (taxForm === 'not_set') return jsonError(400, 'Wybierz formę opodatkowania')
  const records = (parsed.fields.accounting_records as string | null) ?? null
  if (records && !recordsFor(legal, taxForm).includes(records as never))
    return jsonError(400, 'Ta forma ewidencji nie pasuje do formy opodatkowania')
  if (taxForm === 'ryczalt' && parsed.fields.ryczalt_rate == null) return jsonError(400, 'Wybierz stawkę ryczałtu')
  try {
    const { ready } = await loadTaxFormYears(companyId!)
    if (!ready) return jsonError(409, MISSING)
    await upsertTaxFormYears(
      companyId!,
      [
        {
          year,
          tax_form: taxForm,
          accounting_records: (records as never) ?? recordsFor(legal, taxForm)[0] ?? null,
          ryczalt_rate: (parsed.fields.ryczalt_rate as number | null) ?? null,
          note: typeof body?.note === 'string' ? body.note.trim().slice(0, 200) || null : null,
        },
      ],
      g.access.user.id,
    )
    await syncCurrent(companyId!)
    return NextResponse.json({ ok: true })
  } catch (e) {
    return jsonError(safeErrorStatus(e), safeErrorText(e))
  }
}

export async function DELETE(request: NextRequest) {
  const body = await request.json().catch(() => null)
  const companyId = typeof body?.company_id === 'string' ? body.company_id : null
  const g = await requireCompanyAccess(companyId, { write: true })
  if (g.error) return g.error
  if (!canEdit(g.access)) return jsonError(403, 'Formę opodatkowania zmienia właściciel, administrator albo księgowa')
  const year = Number(body?.year)
  try {
    const { rows } = await loadTaxFormYears(companyId!)
    if (rows.length <= 1) return jsonError(400, 'Zostaw co najmniej jeden wpis – to forma firmy')
    const { error } = await createServiceRoleClient()
      .from('company_tax_form_years')
      .delete()
      .eq('company_id', companyId!)
      .eq('year', year)
    if (error) throw new Error(error.message)
    await syncCurrent(companyId!)
    return NextResponse.json({ ok: true })
  } catch (e) {
    return jsonError(safeErrorStatus(e), safeErrorText(e))
  }
}

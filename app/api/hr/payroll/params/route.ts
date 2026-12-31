import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireUser } from '@/lib/auth/company-access'
import { requireSuperAdmin } from '@/lib/company-lifecycle'
import { defaultPayrollParams, diffPayrollParams, PAYROLL_FIELDS, getPath } from '@/lib/hr/payroll-params'
import { loadPayrollParams } from '@/lib/hr/payroll-params-server'
import { fpFsRates, legalRule } from '@/lib/legal/rules'
import { loadFpFsConfirmation, parseJournalRef } from '@/lib/legal/confirmations'
import { safeErrorStatus, safeErrorText } from '@/lib/security/safe-error'

export const dynamic = 'force-dynamic'

const yearOf = (v: unknown) => {
  const y = Number(v)
  return Number.isInteger(y) && y >= 2025 && y <= 2100 ? y : null
}

/** GET ?year= – parametry płacowe roku (stawki ustawowe + zmiany administratora). Dla każdego zalogowanego. */
export async function GET(request: NextRequest) {
  const u = await requireUser()
  if (u.error) return u.error
  const year = yearOf(request.nextUrl.searchParams.get('year')) ?? new Date().getFullYear()
  const supabase = createServiceRoleClient()
  const r = await loadPayrollParams(supabase, year)
  const rates = fpFsRates(year)
  const confirmation = rates.status === 'VERIFIED' ? null : await loadFpFsConfirmation(supabase, year)
  const defaults = defaultPayrollParams(year).params
  return NextResponse.json({
    year,
    exact: r.exact,
    updatedAt: r.updatedAt,
    canEdit: u.user.role === 'super_admin',
    // stawka FP i FS czekająca na Dziennik Ustaw: administrator potwierdza publikację, a KEDU i kwota ZUS się odblokowują
    fpFs:
      rates.status === 'VERIFIED'
        ? null
        : { value: legalRule(`FP-FS-${year}`)?.value ?? `FP i FS ${rates.total}%`, confirmed: confirmation },
    fields: PAYROLL_FIELDS.map(f => ({ ...f, value: getPath(r.params, f.path), default: getPath(defaults, f.path) })),
  })
}

/** PUT { year, values: { 'rates.fp': 2.45, ... } } – zapis zmian (tylko superadmin). Pusta lista zmian przywraca wartości ustawowe. */
export async function PUT(request: NextRequest) {
  const s = await requireSuperAdmin()
  if (s.error) return s.error
  const body = (await request.json().catch(() => ({}))) as {
    year?: unknown
    values?: Record<string, unknown>
    fp_fs_source?: unknown
  }
  const year = yearOf(body.year)
  if (!year) return apiError(400, 'invalid_year')
  if (body.fp_fs_source !== undefined) {
    const source = body.fp_fs_source === null ? null : parseJournalRef(body.fp_fs_source)
    if (body.fp_fs_source !== null && !source)
      return NextResponse.json({ error: 'Wpisz publikację w postaci „Dz.U. 2027 poz. 62”' }, { status: 400 })
    const { error } = await createServiceRoleClient()
      .from('legal_params')
      .upsert(
        {
          kind: 'fp_fs',
          year,
          values: source ? { source } : {},
          updated_by: s.user.id,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'kind,year' },
      )
    if (error)
      return NextResponse.json({ error: safeErrorText(error.message) }, { status: safeErrorStatus(error.message) })
    return NextResponse.json({ ok: true, source })
  }
  const diff = diffPayrollParams(defaultPayrollParams(year).params, body.values ?? {})
  const supabase = createServiceRoleClient()
  const { error } = await supabase
    .from('legal_params')
    .upsert(
      { kind: 'payroll', year, values: diff, updated_by: s.user.id, updated_at: new Date().toISOString() },
      { onConflict: 'kind,year' },
    )
  if (error)
    return NextResponse.json(
      {
        error: /legal_params/.test(safeErrorText(error.message))
          ? 'Brak tabeli legal_params – uruchom migrację 150'
          : safeErrorText(error.message),
      },
      { status: safeErrorStatus(error.message) },
    )
  return NextResponse.json({ ok: true, changed: Object.keys(diff).length })
}

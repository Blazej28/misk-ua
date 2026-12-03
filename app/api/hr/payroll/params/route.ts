import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireUser } from '@/lib/auth/company-access'
import { requireSuperAdmin } from '@/lib/company-lifecycle'
import { defaultPayrollParams, diffPayrollParams, PAYROLL_FIELDS, getPath } from '@/lib/hr/payroll-params'
import { loadPayrollParams } from '@/lib/hr/payroll-params-server'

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
  const r = await loadPayrollParams(createServiceRoleClient(), year)
  const defaults = defaultPayrollParams(year).params
  return NextResponse.json({
    year,
    exact: r.exact,
    updatedAt: r.updatedAt,
    canEdit: u.user.role === 'super_admin',
    fields: PAYROLL_FIELDS.map(f => ({ ...f, value: getPath(r.params, f.path), default: getPath(defaults, f.path) })),
  })
}

/** PUT { year, values: { 'rates.fp': 2.45, ... } } – zapis zmian (tylko superadmin). Pusta lista zmian przywraca wartości ustawowe. */
export async function PUT(request: NextRequest) {
  const s = await requireSuperAdmin()
  if (s.error) return s.error
  const body = (await request.json().catch(() => ({}))) as { year?: unknown; values?: Record<string, unknown> }
  const year = yearOf(body.year)
  if (!year) return NextResponse.json({ error: 'Nieprawidłowy rok' }, { status: 400 })
  const diff = diffPayrollParams(defaultPayrollParams(year).params, body.values ?? {})
  const supabase = createServiceRoleClient()
  const { error } = await supabase
    .from('legal_params')
    .upsert({ kind: 'payroll', year, values: diff, updated_by: s.user.id, updated_at: new Date().toISOString() }, { onConflict: 'kind,year' })
  if (error) return NextResponse.json({ error: /legal_params/.test(error.message) ? 'Brak tabeli legal_params – uruchom migrację 150' : error.message }, { status: 500 })
  return NextResponse.json({ ok: true, changed: Object.keys(diff).length })
}

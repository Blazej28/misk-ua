import { apiError } from '@/lib/http/api-errors'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireHrAccessForPayroll } from '@/lib/hr/access'
import { NextRequest, NextResponse } from 'next/server'
import { requireRowCompanyAccess } from '@/lib/auth/company-access'
import { safeErrorStatus, safeErrorText } from '@/lib/security/safe-error'

const PAYROLL_STATUSES = [
  'draft',
  'calculated',
  'ai_reviewed',
  'sent_to_client',
  'client_approved',
  'approved_by_accountant',
  'paid',
  'booked',
  'archived',
]
const PAYROLL_LOCKED = ['approved_by_accountant', 'paid', 'booked', 'archived']
/** Zatwierdzić listę płac albo cofnąć zatwierdzenie może księgowa, właściciel albo administrator firmy (B-08). */
const PAYROLL_APPROVER_ROLES = ['accountant', 'accountant_admin', 'company_owner', 'company_admin']
const PAYROLL_EDITABLE = ['name', 'pay_period_start', 'pay_period_end', 'payment_date', 'status', 'notes'] as const

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id: __id } = await params
  const __g = await requireRowCompanyAccess('payroll_lists', __id, { permission: 'hr', module: 'hr' })
  if (__g.error) return __g.error
  try {
    const { id } = await params
    const auth = await requireHrAccessForPayroll(id)
    if (auth.error) return auth.error
    const supabase = createServiceRoleClient()

    const { data, error } = await supabase.from('payroll_lists').select('*').eq('id', id).single()

    if (error) throw error
    if (!data) return NextResponse.json({ error: 'Not found' }, { status: 404 })

    return NextResponse.json(data)
  } catch (error: any) {
    console.error('Error:', error)
    return NextResponse.json({ error: safeErrorText(error?.message) }, { status: safeErrorStatus(error?.message) })
  }
}

export async function PUT(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id: __id } = await params
  const __g = await requireRowCompanyAccess('payroll_lists', __id, { permission: 'hr', module: 'hr', write: true })
  if (__g.error) return __g.error
  try {
    const { id } = await params
    const auth = await requireHrAccessForPayroll(id, { write: true })
    if (auth.error) return auth.error
    const supabase = createServiceRoleClient()

    const user = auth.access.user
    // Tylko pola edytowalne z ekranu (lista dozwolonych): sum, autora i firmy nie da się nadpisać z przeglądarki (B-02)
    const raw = ((await request.json().catch(() => ({}))) ?? {}) as Record<string, unknown>
    const body: Record<string, unknown> = {}
    for (const k of PAYROLL_EDITABLE) if (k in raw) body[k] = raw[k]
    if (!Object.keys(body).length) return apiError(400, 'no_changes')
    if ('status' in body) {
      const next = String(body.status ?? '')
      if (!PAYROLL_STATUSES.includes(next)) return apiError(400, 'unknown_status')
      const { data: cur, error: curError } = await supabase
        .from('payroll_lists')
        .select('status')
        .eq('id', id)
        .maybeSingle()
      if (curError) throw curError
      const prev = String(cur?.status ?? '')
      const touchesApproval = PAYROLL_LOCKED.includes(next) || PAYROLL_LOCKED.includes(prev)
      const a = auth.access
      const roles = a.roles ?? (a.role ? [a.role] : [])
      if (touchesApproval && !a.isSuperAdmin && !roles.some(r => PAYROLL_APPROVER_ROLES.includes(r))) {
        return NextResponse.json(
          { error: 'Zatwierdzić listę płac albo cofnąć zatwierdzenie może księgowa, właściciel lub administrator' },
          { status: 403 },
        )
      }
    } else {
      // Zatwierdzona lista jest zamknięta: zmiana nazwy czy dat dopiero po cofnięciu zatwierdzenia
      const { data: cur, error: curError } = await supabase
        .from('payroll_lists')
        .select('status')
        .eq('id', id)
        .maybeSingle()
      if (curError) throw curError
      if (PAYROLL_LOCKED.includes(String(cur?.status ?? ''))) {
        return NextResponse.json(
          { error: 'Lista płac jest zatwierdzona – najpierw cofnij zatwierdzenie' },
          { status: 409 },
        )
      }
    }

    const { data, error } = await supabase
      .from('payroll_lists')
      .update({
        ...body,
        updated_at: new Date().toISOString(),
      })
      .eq('id', id)
      .select()

    if (error) throw error

    await supabase.from('payroll_audit_log').insert([
      {
        company_id: auth.companyId,
        payroll_list_id: id,
        action: 'modified',
        entity_type: 'payroll_list',
        changes: body,
        changed_by: user.id,
      },
    ])

    return NextResponse.json(data?.[0])
  } catch (error: any) {
    console.error('Error:', error)
    return NextResponse.json({ error: safeErrorText(error?.message) }, { status: safeErrorStatus(error?.message) })
  }
}

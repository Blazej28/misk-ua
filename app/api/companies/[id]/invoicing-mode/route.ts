import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { getRequestUser, hasCompanyAccess } from '@/lib/session'
import { safeErrorText } from '@/lib/security/safe-error'

export const dynamic = 'force-dynamic'

/** GET — sposób fakturowania klienta + ustawienia automatycznego pobierania z KSeF. */
export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await getRequestUser()
  if (!user) return NextResponse.json({ error: 'Zaloguj się ponownie' }, { status: 401 })
  const { id } = await params
  if (!(await hasCompanyAccess(user.id, id, user.role))) return NextResponse.json({ error: 'Brak dostępu' }, { status: 403 })
  const supabase = createServiceRoleClient()
  const [{ data: company, error }, { data: integration }] = await Promise.all([
    supabase.from('companies').select('id, invoicing_mode, invoicing_mode_changed_at').eq('id', id).maybeSingle(),
    supabase
      .from('ksef_integrations')
      .select('connection_status, auto_sync_enabled, auto_sync_days_back, last_auto_sync_at, last_auto_sync_status, last_auto_sync_message')
      .eq('company_id', id)
      .maybeSingle(),
  ])
  if (error) return NextResponse.json({ error: safeErrorText(error?.message), hint: 'Uruchom scripts/006-etap1-ksef-pobieranie.sql' }, { status: 500 })
  return NextResponse.json({
    invoicing_mode: company?.invoicing_mode ?? 'external',
    invoicing_mode_changed_at: company?.invoicing_mode_changed_at ?? null,
    integration: integration ?? null,
  })
}

/**
 * PATCH { invoicing_mode?, auto_sync_enabled?, auto_sync_days_back?, purchase_month_rule? ('issue'|'receipt') }
 * Zmieniać może biuro (accountant*, super_admin) albo właściciel/administrator firmy.
 */
export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await getRequestUser()
  if (!user) return NextResponse.json({ error: 'Zaloguj się ponownie' }, { status: 401 })
  const { id } = await params
  const supabase = createServiceRoleClient()

  const global = user.role === 'super_admin'
  if (!global) {
    const { data: cu } = await supabase.from('company_users').select('role').eq('user_id', user.id).eq('company_id', id)
    const roles = (cu ?? []).map((r: { role: string }) => r.role)
    const allowed = roles.some(r => ['accountant', 'accountant_admin', 'company_owner', 'company_admin', 'owner'].includes(r))
    if (!allowed) return NextResponse.json({ error: 'Brak uprawnień do zmiany' }, { status: 403 })
  }

  const body = await request.json().catch(() => ({}))
  if (body.invoicing_mode !== undefined) {
    if (!['external', 'in_app'].includes(body.invoicing_mode)) {
      return NextResponse.json({ error: 'Zła wartość' }, { status: 400 })
    }
    const { error } = await supabase
      .from('companies')
      .update({ invoicing_mode: body.invoicing_mode, invoicing_mode_changed_at: new Date().toISOString() })
      .eq('id', id)
    if (error) return NextResponse.json({ error: safeErrorText(error?.message) }, { status: 400 })
  }

  if (body.purchase_month_rule !== undefined) {
    if (!['issue', 'receipt'].includes(body.purchase_month_rule)) return NextResponse.json({ error: 'Zła reguła miesiąca' }, { status: 400 })
    const { error } = await supabase.from('companies').update({ purchase_month_rule: body.purchase_month_rule }).eq('id', id)
    if (error) return NextResponse.json({ error: safeErrorText(error?.message), hint: 'Uruchom scripts/108-miesiac-ksiegowy-zakupow.sql' }, { status: 400 })
  }

  const integ: Record<string, unknown> = {}
  if (typeof body.auto_sync_enabled === 'boolean') integ.auto_sync_enabled = body.auto_sync_enabled
  if (body.auto_sync_days_back !== undefined) {
    const d = Math.round(Number(body.auto_sync_days_back))
    if (!(d >= 1 && d <= 90)) return NextResponse.json({ error: 'Zakres 1–90 dni' }, { status: 400 })
    integ.auto_sync_days_back = d
  }
  if (Object.keys(integ).length) {
    const { error } = await supabase.from('ksef_integrations').update(integ).eq('company_id', id)
    if (error) return NextResponse.json({ error: safeErrorText(error?.message) }, { status: 400 })
  }

  return NextResponse.json({ success: true })
}

import { apiError } from '@/lib/http/api-errors'
import { canAccessCompany } from '@/lib/auth/company-access'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { getRequestUser } from '@/lib/session'
import { cleanLimitSettings, limitDefinitions, LIMIT_KEYS, type LimitSettings } from '@/lib/office/limits'
import { safeErrorStatus, safeErrorText } from '@/lib/security/safe-error'
import { todayInCountry } from '@/lib/today'

export const dynamic = 'force-dynamic'

const MISSING = 'Brak kolumny limit_settings – uruchom scripts/164-limity-wszystkie-firmy.sql'

async function canEdit(userId: string, role: string | undefined, companyId: string): Promise<boolean> {
  if (role === 'super_admin') return true
  const { data } = await createServiceRoleClient()
    .from('company_users')
    .select('role, companies!inner(deleted_at)')
    .eq('user_id', userId)
    .eq('company_id', companyId)
    .is('companies.deleted_at', null) // usunięta firma: role już nie działają (przegląd 15.12, D-L7)
  return (data ?? []).some((r: { role: string }) =>
    ['accountant', 'accountant_admin', 'company_owner', 'company_admin', 'owner'].includes(r.role),
  )
}

/** GET – limity roczne firmy: które program pokazuje sam, kwoty ustawowe i ustawienia firmy. */
export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await getRequestUser()
  if (!user) return apiError(401, 'login')
  const { id } = await params
  if (!(await canAccessCompany(user, id))) return apiError(403, 'forbidden')
  const supabase = createServiceRoleClient()
  let res = await supabase
    .from('companies')
    .select('id, legal_form, tax_form, accounting_records, vat_payer, ryczalt_rate, limit_settings')
    .eq('id', id)
    .maybeSingle()
  let ready = true
  if (res.error && /limit_settings/.test(res.error.message)) {
    ready = false
    res = (await supabase
      .from('companies')
      .select('id, legal_form, tax_form, accounting_records, vat_payer, ryczalt_rate')
      .eq('id', id)
      .maybeSingle()) as typeof res
  }
  if (res.error)
    return NextResponse.json(
      { error: safeErrorText(res.error?.message) },
      { status: safeErrorStatus(res.error?.message) },
    )
  if (!res.data) return NextResponse.json({ error: 'Nie ma takiej firmy' }, { status: 404 })
  const year = Number(todayInCountry().slice(0, 4))
  const settings = cleanLimitSettings((res.data as { limit_settings?: unknown }).limit_settings)
  // Kasa fiskalna: program pokazuje ją sam po sprzedaży osobom prywatnym – w ustawieniach zakładamy, że może dotyczyć
  const definitions = limitDefinitions(res.data, year)
  return NextResponse.json({ year, ready, settings, definitions, canEdit: await canEdit(user.id, user.role, id) })
}

/** PUT { settings: { [klucz]: { mode: 'auto'|'on'|'off', amount?: number|null } } } – zmienia biuro albo właściciel/administrator firmy. */
export async function PUT(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await getRequestUser()
  if (!user) return apiError(401, 'login')
  const { id } = await params
  if (!(await canEdit(user.id, user.role, id)))
    return NextResponse.json({ error: 'Progi zmienia księgowa albo właściciel firmy' }, { status: 403 })
  // Rola nie wystarczy: zawieszone biuro i superadmin bez potwierdzonego wejścia nie zmieniają danych firmy
  if (!(await canAccessCompany(user, id, { write: true }))) return apiError(403, 'forbidden')
  const body = await request.json().catch(() => ({}))
  const settings: LimitSettings = cleanLimitSettings(body?.settings)
  for (const k of LIMIT_KEYS) if (settings[k] && !settings[k]!.mode && !settings[k]!.amount) delete settings[k]
  const { error } = await createServiceRoleClient().from('companies').update({ limit_settings: settings }).eq('id', id)
  if (error)
    return NextResponse.json({ error: /limit_settings/.test(error.message) ? MISSING : error.message }, { status: 500 })
  return NextResponse.json({ ok: true, settings })
}

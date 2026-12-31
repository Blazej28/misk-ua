import { NextResponse } from 'next/server'
import { requireCompanyAccess } from '@/lib/auth/company-access'
import type { Permission } from '@/lib/team'
import { safeErrorText } from '@/lib/security/safe-error'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { MODULE_KEY } from './core'
import { isMissingTable, NEEDS_MIGRATION } from './server'

/** Dostęp do zleceń: obszar Faktury i sprzedaż oraz włączony moduł; zmiany wymagają uprawnienia do faktur. */
export async function guardServiceOrders(
  companyId: string | null | undefined,
  write = false,
): Promise<{ userId: string; error?: undefined } | { userId?: undefined; error: NextResponse }> {
  const g = await requireCompanyAccess(companyId, {
    permission: write ? ('invoices' as Permission) : undefined,
    view: write ? undefined : 'invoices',
    module: MODULE_KEY,
    write,
  })
  return g.error ? { error: g.error } : { userId: g.access.user.id }
}

/** Firma rekordu z adresu + sprawdzenie dostępu do niej. */
export async function guardOrderRow(table: 'service_orders' | 'service_order_lines', id: string, write = false) {
  const { data } = /^[0-9a-f-]{36}$/i.test(id)
    ? await createServiceRoleClient().from(table).select('company_id').eq('id', id).maybeSingle()
    : { data: null }
  const companyId = (data as { company_id?: string } | null)?.company_id
  if (!companyId) return { error: NextResponse.json({ error: 'Nie znaleziono.' }, { status: 404 }) }
  const g = await guardServiceOrders(companyId, write)
  return g.error ? { error: g.error } : { companyId, userId: g.userId }
}

export function result(r: object | { error: string }, status = 200) {
  if (!('error' in r)) return NextResponse.json(r, { status })
  const m = String(r.error)
  return isMissingTable(m)
    ? NextResponse.json({ error: NEEDS_MIGRATION, needsMigration: true }, { status: 503 })
    : NextResponse.json({ error: safeErrorText(m) }, { status: 400 })
}

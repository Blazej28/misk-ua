import { NextResponse } from 'next/server'
import { safeErrorText } from '@/lib/security/safe-error'
import { requireCompanyAccess } from '@/lib/auth/company-access'
import type { Permission } from '@/lib/team'
import { db, isMissingTable, type Actor } from './server'
import { T } from './texts'

export const MODULE_KEY = 'bookings' as const

/** Dostęp do wizyt: osoba z dostępem do obszaru Faktury i włączonym modułem; zmiany wymagają uprawnienia do faktur. */
export async function guardCompanyBookings(
  companyId: string | null | undefined,
  write = false,
): Promise<{ actor: Actor; error?: undefined } | { actor?: undefined; error: NextResponse }> {
  const g = await requireCompanyAccess(companyId, {
    permission: write ? ('invoices' as Permission) : undefined,
    view: write ? undefined : 'invoices',
    module: MODULE_KEY,
    write,
  })
  if (g.error) return { error: g.error }
  return { actor: { id: g.access.user.id, name: g.access.user.name || g.access.user.email } }
}

export async function rowCompany(
  table: 'booking_appointments' | 'booking_offers' | 'booking_waitlist',
  id: string,
): Promise<string | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null
  const { data } = await db().from(table).select('company_id').eq('id', id).maybeSingle()
  return (data as { company_id?: string } | null)?.company_id ?? null
}

export function errorJson(message: string, status = 400) {
  if (isMissingTable(message))
    return NextResponse.json({ error: T.needsMigration, needsMigration: true }, { status: 503 })
  return NextResponse.json({ error: safeErrorText(message) }, { status })
}

export const notFound = () => NextResponse.json({ error: T.err.notFound }, { status: 404 })

export async function readBody(req: Request): Promise<Record<string, unknown>> {
  const b = await req.json().catch(() => ({}))
  return b && typeof b === 'object' && !Array.isArray(b) ? (b as Record<string, unknown>) : {}
}

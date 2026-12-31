import { NextResponse } from 'next/server'
import { requireCompanyAccess } from '@/lib/auth/company-access'
import type { Permission } from '@/lib/team'
import { safeErrorText } from '@/lib/security/safe-error'
import { MODULE_KEY } from './core'
import { db, isMissingTable, NEEDS_MIGRATION, type Actor } from './server'

/**
 * Dostęp do historii pojazdów: osoba z dostępem do obszaru Faktury i sprzedaż, włączonym modułem
 * i bez blokady modułu w Dostępach firmy; zmiany wymagają uprawnienia do faktur („Tylko podgląd” tylko ogląda).
 * Pracownicy bez konta nie mają tu wstępu – wysyłają zdjęcia tylko na WhatsAppie.
 */
export async function guardCompanyVehicleHistory(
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

/** Firma rekordu (do sprawdzenia dostępu przed operacją na id z adresu). */
export async function rowCompany(
  table: 'vehicle_history_vehicles' | 'vehicle_history_entries' | 'vehicle_history_photos' | 'vehicle_history_workers',
  id: string,
): Promise<string | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null
  const { data } = await db().from(table).select('company_id').eq('id', id).maybeSingle()
  return (data as { company_id?: string } | null)?.company_id ?? null
}

export function errorJson(message: string, status = 400) {
  if (isMissingTable(message))
    return NextResponse.json({ error: NEEDS_MIGRATION, needsMigration: true }, { status: 503 })
  return NextResponse.json({ error: safeErrorText(message) }, { status })
}

export const notFound = () => NextResponse.json({ error: 'Nie znaleziono.' }, { status: 404 })

export async function readBody(req: Request): Promise<Record<string, unknown>> {
  const b = await req.json().catch(() => ({}))
  return b && typeof b === 'object' && !Array.isArray(b) ? (b as Record<string, unknown>) : {}
}

export function result<X extends object>(r: X | { error: string }, status = 200) {
  return 'error' in r ? errorJson(r.error) : NextResponse.json(r, { status })
}

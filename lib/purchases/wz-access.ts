import { createServiceRoleClient } from '@/lib/supabase/server'
import { type CompanyAccess } from '@/lib/auth/company-access'
import { effectivePermissions } from '@/lib/team'
import { NextResponse } from 'next/server'
import { WZ_T } from './wz-texts'

/**
 * Dostęp do WZ od dostawców: każdy członek firmy z włączonym modułem „WZ od dostawców” (niezależnym od Projektów i WZ wystawianych).
 * Pracownik (rola „Pracownik”) widzi i zmienia tylko WZ, które sam dodał.
 */
export const WZ_ACCESS = { module: 'wz_received', ownOnly: true } as const
/** Zapis WZ (dodanie, zmiana, usunięcie): bez roli „Tylko podgląd” i poziomu modułu „podgląd” (A-M1, przegląd 15.12). */
export const WZ_WRITE = { ...WZ_ACCESS, write: true } as const

export function canTouchNote(access: CompanyAccess, note: { created_by: string | null }) {
  return !access.ownOnly || note.created_by === access.user.id
}

export async function loadNote(id: string) {
  const supabase = createServiceRoleClient()
  const { data } = await supabase.from('received_delivery_notes').select('*').eq('id', id).maybeSingle()
  return data as
    | (Record<string, unknown> & {
        id: string
        company_id: string
        created_by: string | null
        invoice_id: string | null
      })
    | null
}

/** Projekty firmy do wyboru (w trakcie na górze) i czy osoba może dodać nowy projekt. */
export async function projectChoices(companyId: string, access: CompanyAccess) {
  const supabase = createServiceRoleClient()
  const { data } = await supabase
    .from('projects')
    .select('id, name, status, contract_number, kind')
    .eq('company_id', companyId)
    .order('name')
  const projects = (
    (data ?? []) as {
      id: string
      name: string
      status: string | null
      contract_number: string | null
      kind: string | null
    }[]
  ).sort(
    (a, b) =>
      Number(a.status !== 'active') - Number(b.status !== 'active') ||
      a.name.localeCompare(b.name, 'pl', { sensitivity: 'base' }),
  )
  const perms = access.isSuperAdmin ? effectivePermissions('company_owner') : access.permissions
  return { projects, canCreateProject: perms.includes('invoices') }
}

export const notFound = () => NextResponse.json({ error: WZ_T.errNotFound }, { status: 404 })

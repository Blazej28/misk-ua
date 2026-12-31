import { NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { dbError } from '@/lib/invoicing/api-guard'

/** Projekt oferty musi należeć do tej samej firmy. Zwraca komunikat błędu albo null. */
export async function checkOfferProject(companyId: string, projectId: unknown): Promise<string | null> {
  if (typeof projectId !== 'string' || !projectId) return null
  const supabase = createServiceRoleClient()
  const { data } = await supabase.from('projects').select('company_id').eq('id', projectId).maybeSingle()
  return data && data.company_id === companyId ? null : 'Nie znaleziono projektu'
}

/** Błąd bazy; brak tabeli ofert = podpowiedź, który skrypt SQL uruchomić. */
export function offerDbError(message: string) {
  if (/sales_offers/.test(message) && /does not exist|schema cache|Could not find/i.test(message)) {
    return NextResponse.json(
      { error: 'Brak tabeli ofert w bazie. Uruchom w Supabase skrypt scripts/061-cennik-uslug-oferty.sql.' },
      { status: 500 },
    )
  }
  return dbError(message)
}

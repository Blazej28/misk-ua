import { createServiceRoleClient } from '@/lib/supabase/server'
import { hrMigrationDocumentIds } from '@/lib/przeniesienie/hr-files'
import { allRows } from '@/lib/supabase/fetch-all'

/** Początek notatki, którą dostaje PDF z listą płac albo rachunkami (lib/hr/accountant-payroll-import.ts). */
export const PAYROLL_NOTE = 'Dokument płacowy od księgowej'

type Access = { isSuperAdmin: boolean; permissions: readonly string[]; user: { id: string } }

/**
 * Dokumenty firmy ukryte przed osobą bez Kadr: akta i listy płac z Panelu Bomba oraz PDF-y z płacami od księgowej.
 * Są w nich zarobki wszystkich osób, a „Moje dokumenty” widzą też Fakturzysta i „Tylko podgląd”.
 * Plik, który osoba dodała sama (np. swój rachunek do zlecenia), dalej widzi.
 */
export async function hiddenHrDocumentIds(access: Access, companyId: string): Promise<Set<string>> {
  if (access.isSuperAdmin || access.permissions.includes('hr')) return new Set()
  return hrDocumentIdsHiddenFrom(access.user.id, companyId)
}

/** Jak wyżej dla listy z wielu firm naraz: `companyIds` to firmy, w których ta osoba nie ma Kadr. */
export async function hiddenHrDocumentIdsIn(userId: string, companyIds: readonly string[]): Promise<Set<string>> {
  const out = new Set<string>()
  for (let i = 0; i < companyIds.length; i += 10)
    for (const ids of await Promise.all(companyIds.slice(i, i + 10).map(id => hrDocumentIdsHiddenFrom(userId, id))))
      for (const id of ids) out.add(id)
  return out
}

/** Jak wyżej, gdy brak Kadr jest już sprawdzony. Błąd odczytu to wyjątek, żeby lista płac nie pokazała się przez pomyłkę. */
export async function hrDocumentIdsHiddenFrom(userId: string, companyId: string): Promise<Set<string>> {
  const db = createServiceRoleClient()
  const [ids, entries, noted] = await Promise.all([
    hrMigrationDocumentIds(companyId),
    allRows(
      db
        .from('payroll_entries')
        .select('id, document_id:details->>document_id')
        .eq('company_id', companyId)
        .not('details->>document_id', 'is', null),
    ),
    allRows(
      db.from('documents').select('id').eq('company_id', companyId).like('verification_note', `${PAYROLL_NOTE}%`),
    ),
  ])
  const error = entries.error ?? noted.error
  if (error) throw new Error(error.message)
  for (const r of (entries.data ?? []) as { document_id: string }[]) ids.add(r.document_id)
  for (const r of (noted.data ?? []) as { id: string }[]) ids.add(String(r.id))
  if (!ids.size) return ids
  const own = await allRows(db.from('documents').select('id').eq('company_id', companyId).eq('uploaded_by', userId))
  if (own.error) throw new Error(own.error.message)
  for (const r of own.data as { id: string }[]) ids.delete(String(r.id))
  return ids
}

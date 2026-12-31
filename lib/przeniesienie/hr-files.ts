import { createServiceRoleClient } from '@/lib/supabase/server'
import { MIGRATION_ITEMS } from './checklist'

/** Pozycje „Pracownicy i płace” z Panelu Bomba: akta pracowników i listy płac ze starego biura. */
export const HR_MIGRATION_ITEM_KEYS = MIGRATION_ITEMS.filter(i => i.group === 'kadry').map(i => i.key)

export const isHrMigrationItem = (itemKey: string | null | undefined) =>
  !!itemKey && HR_MIGRATION_ITEM_KEYS.includes(itemKey)

/**
 * Dokumenty (Moje dokumenty) zapisane z pozycji kadrowych Panelu Bomba – widzi je tylko osoba z Kadrami
 * (audyt 20.12.2026 S3-N02). Błąd odczytu (baza bez migracji 411) = brak takich dokumentów.
 */
export async function hrMigrationDocumentIds(companyId: string): Promise<Set<string>> {
  const { data, error } = await createServiceRoleClient()
    .from('data_migration_files')
    .select('document_id')
    .eq('company_id', companyId)
    .in('item_key', HR_MIGRATION_ITEM_KEYS)
    .not('document_id', 'is', null)
  if (error) return new Set()
  return new Set((data ?? []).map(r => String(r.document_id)))
}

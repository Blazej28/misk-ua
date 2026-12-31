import { createServiceRoleClient } from '@/lib/supabase/server'

/** Specjalne wartości created_by / issued_by, które nie są id użytkownika. */
const SYSTEM_AUTHORS: Record<string, string> = { recurring: 'automat (faktura cykliczna)' }

type Authored = { created_by?: string | null; issued_by?: string | null }

/**
 * Dopisuje do faktur imiona i nazwiska osób, które je utworzyły (created_by_name)
 * i wystawiły (issued_by_name). Brak użytkownika w bazie = null.
 */
export async function withAuthorNames<T extends Authored>(
  rows: T[],
): Promise<(T & { created_by_name: string | null; created_by_phone: string | null; issued_by_name: string | null })[]> {
  const ids = [
    ...new Set(rows.flatMap(r => [r.created_by, r.issued_by]).filter((v): v is string => !!v && !SYSTEM_AUTHORS[v])),
  ]
  const names = new Map<string, string>()
  const phones = new Map<string, string>()
  if (ids.length) {
    const { data } = await createServiceRoleClient().from('users').select('id, name, email, phone').in('id', ids)
    for (const u of data ?? []) {
      names.set(u.id as string, (u.name as string | null)?.trim() || (u.email as string | null) || '')
      if (u.phone) phones.set(u.id as string, u.phone as string)
    }
  }
  const nameOf = (id: string | null | undefined) => (!id ? null : (SYSTEM_AUTHORS[id] ?? names.get(id) ?? null))
  return rows.map(r => ({
    ...r,
    created_by_name: nameOf(r.created_by),
    created_by_phone: (r.created_by && phones.get(r.created_by)) || null,
    issued_by_name: nameOf(r.issued_by),
  }))
}

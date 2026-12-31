import { createServiceRoleClient } from '@/lib/supabase/server'

/**
 * Historia nadawania i odbierania dostępu do firmy (tabela company_access_events, migracja 213).
 * Każda zmiana w zespole firmy zostawia wpis: kto, komu, co (rola, uprawnienia przed i po) i kiedy.
 * Zapis nigdy nie blokuje samej operacji – bez tabeli (migracja nieuruchomiona) tylko log w konsoli.
 */
export type AccessAction =
  | 'invited' // wysłane zaproszenie
  | 'invite_revoked' // anulowane zaproszenie
  | 'granted' // osoba dostała dostęp (przyjęte zaproszenie, zatwierdzona prośba, „Zostań księgową”)
  | 'changed' // zmiana roli albo uprawnień
  | 'removed' // odebrany dostęp
  | 'share_confirmed' // właściciel potwierdził dostęp udostępniony przez księgową
  | 'exported' // masowy eksport danych firmy (księgi, dekrety, archiwum, faktury z KSeF)
  | 'support_viewed' // obsługa MiSK obejrzała dane firmy (tryb superadmina w WhatsApp; migracja 424)

export interface AccessEventInput {
  companyId: string
  action: AccessAction
  actor: { id: string; name?: string | null } | null
  target: { userId?: string | null; name?: string | null; email?: string | null }
  role?: string | null
  permissions?: string[] | null
  details?: Record<string, unknown>
}

export async function logAccessEvent(e: AccessEventInput): Promise<void> {
  try {
    const { error } = await createServiceRoleClient()
      .from('company_access_events')
      .insert({
        company_id: e.companyId,
        action: e.action,
        actor_id: e.actor?.id ?? null,
        actor_name: e.actor?.name ?? null,
        target_user_id: e.target.userId ?? null,
        target_name: e.target.name ?? null,
        target_email: e.target.email ?? null,
        role: e.role ?? null,
        permissions: e.permissions ?? null,
        details: e.details ?? {},
      })
    if (error) console.error('[access-history] zapis:', error.message)
  } catch (err) {
    console.error('[access-history] zapis:', (err as Error).message)
  }
}

/** Imię i e-mail osoby (do wpisu w historii), gdy trasa zna tylko user_id. */
export async function personOf(
  userId: string | null | undefined,
): Promise<{ userId: string | null; name: string | null; email: string | null }> {
  if (!userId) return { userId: null, name: null, email: null }
  const { data } = await createServiceRoleClient().from('users').select('name, email').eq('id', userId).maybeSingle()
  const u = data as { name?: string | null; email?: string | null } | null
  return { userId, name: u?.name ?? null, email: u?.email ?? null }
}

/**
 * Wpis „Eksport danych” w Historii dostępów: kto i kiedy pobrał masowo dane firmy i jaki zakres.
 * Superadmin w „Widoku jako” jest zapisany jako obsługa MiSK. Zapis nie blokuje pobrania (jak logAccessEvent).
 */
export async function logDataExport(
  companyId: string,
  user: { id: string; name?: string | null; email?: string | null; previewBy?: { id: string; name: string } },
  scope: string,
  count?: number,
): Promise<void> {
  const who = user.name === undefined ? await personOf(user.id).catch(() => null) : null
  const name = user.name ?? who?.name ?? null
  const email = user.email ?? who?.email ?? null
  await logAccessEvent({
    companyId,
    action: 'exported',
    actor: user.previewBy ? { id: user.previewBy.id, name: user.previewBy.name } : { id: user.id, name },
    target: { userId: user.id, name, email },
    details: {
      scope: scope.slice(0, 200),
      ...(typeof count === 'number' ? { count } : {}),
      ...(user.previewBy ? { source: 'superadmin' } : {}),
    },
  })
}

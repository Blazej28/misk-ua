import { createServiceRoleClient } from '@/lib/supabase/server'
import { contactRows, type ContactSuggestion } from './contacts-core'
import type { MailAddress } from './types'

/**
 * Książka adresowa Poczty (tabela mail_contacts, scripts/418): adresy, na które osoba pisała, i nadawcy maili
 * z jej skrzynek. Każda osoba ma swoją listę. Brak tabeli (przed migracją) = po cichu bez podpowiedzi.
 */
const TABLE = 'mail_contacts'
const db = () => createServiceRoleClient()

/** Po wysyłce: adresaci +1 do licznika wysłanych. */
export async function rememberSent(
  userId: string,
  addrs: (MailAddress | null | undefined)[],
  ownEmails: string[] = [],
): Promise<void> {
  const rows = contactRows(addrs, { exclude: ownEmails })
  if (!rows.length) return
  try {
    const { data } = await db()
      .from(TABLE)
      .select('email, name, sent_count')
      .eq('user_id', userId)
      .in(
        'email',
        rows.map(r => r.email),
      )
    const prev = new Map((data ?? []).map(r => [String(r.email), r]))
    const now = new Date().toISOString()
    await db()
      .from(TABLE)
      .upsert(
        rows.map(r => {
          const p = prev.get(r.email)
          return {
            user_id: userId,
            email: r.email,
            name: r.name ?? (p?.name as string | null) ?? null,
            sent_count: Number(p?.sent_count ?? 0) + 1,
            last_sent_at: now,
            last_seen_at: now,
          }
        }),
        { onConflict: 'user_id,email' },
      )
  } catch (e) {
    console.error('[poczta] kontakty – zapis wysłanych', (e as Error).message)
  }
}

/** Adresy z listy maili (nadawcy i adresaci) – dopisuje tylko nowe, istniejących nie zmienia. */
export async function rememberSeen(
  userId: string,
  addrs: (MailAddress | null | undefined)[],
  ownEmails: string[] = [],
): Promise<void> {
  const rows = contactRows(addrs, { exclude: ownEmails, skipAutomated: true })
  if (!rows.length) return
  try {
    await db()
      .from(TABLE)
      .upsert(
        rows.map(r => ({ user_id: userId, email: r.email, name: r.name, received_count: 1 })),
        { onConflict: 'user_id,email', ignoreDuplicates: true },
      )
  } catch (e) {
    console.error('[poczta] kontakty – zapis odebranych', (e as Error).message)
  }
}

/** Adresy osoby do podpowiedzi (do 400 najczęściej używanych; filtr po wpisanym fragmencie robi mergeSuggestions). */
export async function loadContacts(userId: string): Promise<ContactSuggestion[]> {
  try {
    const { data, error } = await db()
      .from(TABLE)
      .select('email, name, sent_count')
      .eq('user_id', userId)
      .order('sent_count', { ascending: false })
      .order('last_seen_at', { ascending: false })
      .limit(400)
    if (error) return []
    return (data ?? []).map(r => ({
      email: String(r.email),
      name: (r.name as string | null) ?? null,
      sent: Number(r.sent_count ?? 0),
    }))
  } catch {
    return []
  }
}

/** Nadawcy maili przyjętych na adres MiSK firmy (Poczta → adres MiSK) – podpowiedzi z maili firmowych. */
export async function companyInboundSenders(companyId: string): Promise<ContactSuggestion[]> {
  try {
    const { data } = await db()
      .from('email_inbound_log')
      .select('from_email')
      .eq('company_id', companyId)
      .or('handled_action.is.null,handled_action.neq.spam')
      .order('created_at', { ascending: false })
      .limit(300)
    return contactRows(
      (data ?? []).map(r => ({ address: String(r.from_email ?? '') })),
      { skipAutomated: true },
    ).map(r => ({ email: r.email, name: null, sent: 0 }))
  } catch {
    return []
  }
}

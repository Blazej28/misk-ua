import { createServiceRoleClient } from '@/lib/supabase/server'
import { allRows } from '@/lib/supabase/fetch-all'
import { isMissingTable } from '@/lib/db-missing'

/**
 * „Pobierz swoje dane” (audyt T2-09; art. 15 i 20 RODO): wszystko, co program ma o koncie jednej osoby, w jednym pliku.
 * Tylko tabele, w których wiersz należy do tej osoby (kolumna user_id). Danych firm tu nie ma: te pobiera się
 * w „Eksport danych firmy”, bo należą do firmy i dotyczą też innych ludzi.
 */
export const PERSONAL_TABLES: Record<string, string> = {
  company_users: 'Dostępy do firm',
  user_login_events: 'Logowania',
  user_activity_daily: 'Aktywność w programie',
  user_feature_prefs: 'Ustawienia programu',
  privacy_consents: 'Zgody i akceptacje',
  signup_sources: 'Skąd trafiłeś do programu',
  miska_conversations: 'Pytania do MiSKi',
  miska_reminders: 'Przypomnienia MiSKi',
  voice_messages: 'Wiadomości głosowe (tekst)',
  company_formations: 'Wnioski „Załóż firmę”',
  mail_contacts: 'Książka adresowa Poczty',
  planned_absences: 'Zaplanowane nieobecności',
  personal_accounts: 'Konto prywatne',
  personal_incomes: 'Przychody prywatne',
  personal_expenses: 'Wydatki prywatne',
  personal_receipts: 'Paragony prywatne',
  personal_budgets: 'Budżety prywatne',
  personal_plans: 'Plany prywatne',
  personal_mails: 'Maile na adres prywatny',
  personal_tax_documents: 'Dokumenty do PIT',
  personal_bank_statements: 'Wyciągi prywatne',
  personal_bank_transactions: 'Operacje bankowe prywatne',
  tax_returns: 'Zeznania roczne',
}

/** Tabele bez kolumny `id`: klucz do stronicowania. */
export const PERSONAL_KEYS: Record<string, string | string[]> = {
  user_feature_prefs: ['user_id', 'flag'],
  mail_contacts: ['user_id', 'email'],
  personal_accounts: 'user_id',
  personal_budgets: ['user_id', 'category'],
  personal_plans: 'user_id',
}

/** Hasła, klucze i tokeny nigdy nie wychodzą, nawet do właściciela konta: plik może trafić w obce ręce. */
const SECRET = /(password|secret|token|hash|sealed|credential|public_key|totp|_enc$|_key$)/i

export function withoutSecrets(row: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(row).filter(([k]) => !SECRET.test(k)))
}

/** Odpowiedzi MiSKi mają dane firm, a dostęp do firmy mógł się już skończyć: w pliku są tylko pytania tej osoby. */
const COLUMNS: Record<string, string> = {
  miska_conversations: 'id, created_at, channel, company_name, question',
}

export async function personalExport(userId: string): Promise<Record<string, unknown>> {
  const db = createServiceRoleClient()
  const user = await db.from('users').select('*').eq('id', userId).maybeSingle()
  if (user.error) throw new Error(user.error.message)
  const out: Record<string, unknown> = { Konto: withoutSecrets((user.data ?? {}) as Record<string, unknown>) }
  const tables = Object.entries(PERSONAL_TABLES)
  const results = await Promise.all(
    tables.map(([table]) =>
      allRows(
        db
          .from(table)
          .select(COLUMNS[table] ?? '*')
          .eq('user_id', userId),
        { key: PERSONAL_KEYS[table] ?? 'id' },
      ),
    ),
  )
  results.forEach((r, i) => {
    const [table, label] = tables[i]
    if (r.error) {
      if (isMissingTable(r.error)) return
      // Niepełny plik wyglądałby jak komplet
      throw new Error(`${table}: ${r.error.message}`)
    }
    if (r.data.length) out[label] = (r.data as unknown as Record<string, unknown>[]).map(withoutSecrets)
  })
  return out
}

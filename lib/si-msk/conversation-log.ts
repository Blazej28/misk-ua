import { createServiceRoleClient } from '@/lib/supabase/server'

/**
 * Log wszystkich rozmów z MiSKA (WhatsApp i czat w aplikacji) do testów w panelu superadmina
 * (/nimda/rozmowy-miska, tabela miska_conversations z migracji 088).
 * Zapis nigdy nie psuje odpowiedzi dla użytkownika: błąd bazy tylko w logach serwera.
 */

export type MiskaChannel = 'whatsapp' | 'app'

/** Ścieżka, którą system wybrał dla wiadomości */
export type MiskaRoute =
  | 'akcja' // router akcji WhatsApp (dokumenty, protokół, wiadomość do księgowej, tankowanie…)
  | 'regula' // sztywna reguła słów kluczowych (ZUS, VAT, PIT…)
  | 'wzorzec' // wzorce odpowiedzi z bazy
  | 'miska' // model AI (z narzędziami)
  | 'nieznany_numer'
  | 'superadmin' // tryb superadmina na WhatsAppie („SA …”), tylko odczyt
  | 'blad'

export interface MiskaLogRow {
  channel: MiskaChannel
  company_id?: string | null
  company_name?: string | null
  user_id?: string | null
  user_name?: string | null
  phone?: string | null
  question: string
  answer?: string | null
  route?: MiskaRoute | null
  intent?: string | null
  confidence?: number | null
  status?: 'ok' | 'pending' | 'error'
  error?: string | null
  response_ms?: number | null
  has_media?: boolean
  whatsapp_message_id?: string | null
  invoice_id?: string | null
  /** Model AI i zużyte tokeny (koszt liczy /nimda/koszt-miski wg lib/si-msk/pricing.ts) */
  model?: string | null
  input_tokens?: number | null
  output_tokens?: number | null
}

/** Zużycie jednego wywołania modelu, do zapisania w logu */
export interface MiskaUsage {
  model: string
  input_tokens: number | null
  output_tokens: number | null
}

const clip = (s: string | null | undefined, n: number) => (s == null ? null : s.slice(0, n))

export async function logMiskaConversation(row: MiskaLogRow): Promise<string | null> {
  try {
    const supabase = createServiceRoleClient()
    const { data, error } = await supabase
      .from('miska_conversations')
      .insert({
        ...row,
        question: (row.question ?? '').slice(0, 8000),
        answer: clip(row.answer, 8000),
        error: clip(row.error, 1000),
        intent: clip(row.intent, 200),
        status: row.status ?? 'ok',
        answered_at: row.status === 'pending' ? null : new Date().toISOString(),
      })
      .select('id')
      .single()
    if (error) {
      console.error('[miska-log] zapis:', error.code)
      return null
    }
    return data.id as string
  } catch (e) {
    console.error('[miska-log] zapis:', (e as Error).message)
    return null
  }
}

/** Uzupełnia wpis, gdy odpowiedź przyszła później (np. MiSKA na WhatsAppie odpowiada osobną wiadomością). */
export async function finishMiskaConversation(
  id: string | null,
  patch: {
    answer?: string | null
    status?: 'ok' | 'error'
    error?: string | null
    response_ms?: number | null
    intent?: string | null
    invoice_id?: string | null
    usage?: MiskaUsage | null
  },
): Promise<void> {
  if (!id) return
  try {
    const supabase = createServiceRoleClient()
    const upd: Record<string, unknown> = { answered_at: new Date().toISOString(), status: patch.status ?? 'ok' }
    if (patch.answer !== undefined) upd.answer = clip(patch.answer, 8000)
    if (patch.error !== undefined) upd.error = clip(patch.error, 1000)
    if (patch.response_ms !== undefined) upd.response_ms = patch.response_ms
    if (patch.intent) upd.intent = clip(patch.intent, 200)
    if (patch.invoice_id) upd.invoice_id = patch.invoice_id
    if (patch.usage) Object.assign(upd, patch.usage)
    const { error } = await supabase.from('miska_conversations').update(upd).eq('id', id)
    if (error) console.error('[miska-log] uzupełnienie:', error.code)
  } catch (e) {
    console.error('[miska-log] uzupełnienie:', (e as Error).message)
  }
}

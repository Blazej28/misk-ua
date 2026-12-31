import { isMissingTable } from '@/lib/db-missing'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { handleReceivedEmail, type ReceivedEmailEvent } from './inbound'

/**
 * Zdarzenia „email.received” zapisane przed odpowiedzią dla Resend (audyt 360, PERF-10). Dostawca po 200 nie ponawia,
 * więc bez tego zapisu mail przepadał, gdy funkcja zginęła albo baza zawiodła na początku obsługi.
 * Kopia zdarzenia (bez treści maila) znika po obsłudze.
 */
const TABLE = 'email_inbound_events'
/** Dłużej niż limit funkcji webhooka (300 s) */
const RESUME_AFTER_MS = 10 * 60_000
const MAX_ATTEMPTS = 3

const now = () => new Date().toISOString()

/** `new` = obsługujemy teraz; `known` = zdarzenie już zapisane (ponowiony webhook). Błąd bazy rzuca – trasa odda 5xx. */
export async function storeEmailEvent(event: ReceivedEmailEvent): Promise<'new' | 'known'> {
  const db = createServiceRoleClient()
  const { data, error } = await db
    .from(TABLE)
    .upsert(
      { email_id: String(event.data?.email_id), payload: event, status: 'processing', attempts: 1 },
      { onConflict: 'email_id', ignoreDuplicates: true },
    )
    .select('email_id')
  if (error) {
    // Baza bez migracji 526: obsługa od razu, jak dawniej (duble zatrzymuje unikalny wpis w liście maili)
    if (isMissingTable(error)) return 'new'
    throw new Error(error.message)
  }
  if (Math.random() < 0.02)
    await db
      .from(TABLE)
      .delete()
      .neq('status', 'processing')
      .lt('created_at', new Date(Date.now() - 7 * 86_400_000).toISOString())
  return data?.length ? 'new' : 'known'
}

/** Obsługa zapisanego zdarzenia. Błąd zostawia je „processing” – wznowi je cron. */
export async function processEmailEvent(event: ReceivedEmailEvent): Promise<Record<string, unknown>> {
  const out = await handleReceivedEmail(event)
  const { error } = await createServiceRoleClient()
    .from(TABLE)
    .update({ status: 'done', payload: null, updated_at: now() })
    .eq('email_id', String(event.data?.email_id))
  if (error && !isMissingTable(error)) console.error('[email/inbound] koniec obsługi zdarzenia:', error.message)
  return out
}

/** Cron co 15 min: maile, których obsługa przerwała się przed zapisem w firmie – najwyżej 3 próby, z ostatnich 3 dni. */
export async function resumeEmailEvents(deadline: number, at = Date.now()) {
  const db = createServiceRoleClient()
  const out = { resumed: 0, gaveUp: 0 }
  const { data, error } = await db
    .from(TABLE)
    .select('email_id, payload, attempts')
    .eq('status', 'processing')
    .lt('updated_at', new Date(at - RESUME_AFTER_MS).toISOString())
    .gt('created_at', new Date(at - 3 * 86_400_000).toISOString())
    .order('created_at')
    .limit(20)
  if (error) {
    if (isMissingTable(error)) return { ...out, skipped: 'brak migracji 526' }
    throw new Error(`Poczta – zdarzenia: ${error.message}`)
  }
  for (const r of data ?? []) {
    if (Date.now() > deadline) break
    const attempts = Number(r.attempts ?? 0)
    if (attempts >= MAX_ATTEMPTS || !r.payload) {
      // Kopia zostaje: w niej jest nadawca i temat, po których można odzyskać mail z Resend
      await db.from(TABLE).update({ status: 'failed', updated_at: now() }).eq('email_id', r.email_id)
      console.error('[email/inbound] obsługa maila nie powiodła się po próbach:', r.email_id)
      out.gaveUp++
      continue
    }
    // Warunkowe przejęcie: równoległy cron nie obsłuży tego samego maila drugi raz
    const { data: took } = await db
      .from(TABLE)
      .update({ attempts: attempts + 1, updated_at: now() })
      .eq('email_id', r.email_id)
      .eq('status', 'processing')
      .eq('attempts', attempts)
      .select('email_id')
    if (!took?.length) continue
    try {
      await processEmailEvent(r.payload as ReceivedEmailEvent)
      out.resumed++
    } catch (e) {
      console.error('[email/inbound] wznowienie zdarzenia', r.email_id, (e as Error).message)
    }
  }
  return out
}

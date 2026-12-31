import { createServiceRoleClient } from '@/lib/supabase/server'
import { safeErrorText } from '@/lib/security/safe-error'
import { EVENT_HANDLERS, type EventPayloads, type EventType } from './handlers'

/**
 * Zdarzenia między modułami (przegląd architektury A1-01).
 *
 * Moduł, w którym coś się stało (np. faktury: „faktura wystawiona”), zapisuje zdarzenie i nie wie, kto na nie
 * reaguje. Obsługa (prowizja biura, dostarczenie do nabywcy, dokumenty…) jest w lib/events/handlers.ts.
 * Kroki biegną od razu po zapisie; nieudane ponawia cron /api/cron/zdarzenia – tylko te, które jeszcze nie przeszły.
 * Klucz (np. id faktury) chroni przed podwójną obsługą tego samego zdarzenia.
 */

type EventRow = {
  id: string | null
  type: EventType
  payload: Record<string, unknown>
  done_handlers: string[]
  attempts: number
}

export const MAX_ATTEMPTS = 10
/**
 * Cron nie rusza młodszych zdarzeń: żądanie, które je zapisało, może jeszcze trwać (najdłuższa trasa ma 300 s).
 * Przy `file.delete` wiersz mógł nie być jeszcze usunięty, a przy fakturze kroki biegłyby dwa razy naraz.
 */
export const RETRY_AFTER_MS = 10 * 60_000

/** Czy brak tabeli (przed migracją 340) – wtedy obsługa od razu, bez zapisu i ponawiania. */
function missingTable(e: { code?: string; message?: string } | null): boolean {
  return !!e && (e.code === '42P01' || e.code === 'PGRST205' || /domain_events/.test(e.message ?? ''))
}

export async function emitEvent<T extends EventType>(
  type: T,
  key: string,
  payload: EventPayloads[T],
  companyId?: string | null,
): Promise<{ ok: boolean; errors: string[] }> {
  const supabase = createServiceRoleClient()
  const { data, error } = await supabase
    .from('domain_events')
    .upsert({ type, key, payload, company_id: companyId ?? null }, { onConflict: 'type,key', ignoreDuplicates: true })
    .select('id, type, payload, done_handlers, attempts')
  if (error && !missingTable(error)) {
    console.error(`[events] zapis ${type}:`, error.message)
  }
  // To samo zdarzenie było już zapisane (np. podwójne wystawienie) – obsługą zajmuje się pierwszy zapis albo cron
  if (!error && !data?.length) return { ok: true, errors: [] }
  const row: EventRow = (data?.[0] as EventRow | undefined) ?? {
    id: null,
    type,
    payload: payload as Record<string, unknown>,
    done_handlers: [],
    attempts: 0,
  }
  return dispatch(row)
}

/**
 * Zajmuje zdarzenie dla tego procesu. Drugi proces z tym samym odczytem trafia na zmieniony licznik prób, a późniejszy na
 * `locked_until`, więc kroki nie biegną dwa razy naraz. Licznik prób jest też znakiem właściciela: wynik zapisuje tylko
 * ten, czyja próba jest ostatnia. null = zdarzenie ma już kto inny albo jest załatwione.
 */
async function claim(row: EventRow & { id: string }): Promise<EventRow | null> {
  const now = Date.now()
  const { data, error } = await createServiceRoleClient()
    .from('domain_events')
    .update({ attempts: (row.attempts ?? 0) + 1, locked_until: new Date(now + RETRY_AFTER_MS).toISOString() })
    .eq('id', row.id)
    .eq('attempts', row.attempts ?? 0)
    .is('processed_at', null)
    .lt('locked_until', new Date(now).toISOString())
    .select('id, type, payload, done_handlers, attempts')
  if (error) throw new Error(error.message)
  return (data?.[0] as EventRow | undefined) ?? null
}

/** Uruchamia kroki zdarzenia, których jeszcze nie wykonano, i zapisuje wynik. `busy` = zajmuje się nim inny proces. */
export async function dispatch(event: EventRow): Promise<{ ok: boolean; errors: string[]; busy?: boolean }> {
  let row = event
  if (event.id) {
    try {
      const mine = await claim(event as EventRow & { id: string })
      if (!mine) return { ok: true, errors: [], busy: true }
      row = mine
    } catch (e) {
      // Bez zajęcia nie wiemy, czy kroków nie wykonuje kto inny: zdarzenie zostaje dla crona
      console.error('[events] zajęcie zdarzenia:', (e as Error).message)
      return { ok: false, errors: [safeErrorText(e)] }
    }
  }
  /** Zapis wyniku tylko przez właściciela próby; false = przejął ją inny proces. */
  const save = async (patch: Record<string, unknown>): Promise<boolean> => {
    if (!row.id) return true
    const { data, error } = await createServiceRoleClient()
      .from('domain_events')
      .update(patch)
      .eq('id', row.id)
      .eq('attempts', row.attempts)
      .select('id')
    if (error) console.error('[events] zapis wyniku:', error.message)
    return !!error || !!data?.length
  }
  const steps = Object.entries(EVENT_HANDLERS[row.type] ?? {})
  const done = new Set(row.done_handlers ?? [])
  const errors: string[] = []
  for (const [name, run] of steps) {
    if (done.has(name)) continue
    try {
      await (run as (p: unknown) => Promise<void>)(row.payload)
      done.add(name)
    } catch (e) {
      errors.push(`${name}: ${safeErrorText(e)}`)
      console.error(`[events] ${row.type} → ${name}:`, (e as Error).message)
      continue
    }
    // Zrobiony krok zapisujemy od razu: gdy proces padnie w następnym, ponowienie go nie powtórzy
    if (steps.length > 1) {
      const locked_until = new Date(Date.now() + RETRY_AFTER_MS).toISOString()
      if (!(await save({ done_handlers: [...done], locked_until }))) return { ok: true, errors: [], busy: true }
    }
  }
  await save({
    done_handlers: [...done],
    last_error: errors.length ? errors.join('; ').slice(0, 2000) : null,
    processed_at: errors.length ? null : new Date().toISOString(),
    locked_until: new Date(0).toISOString(),
  })
  return { ok: !errors.length, errors }
}

/** Cron: ponawia zdarzenia z nieudanymi krokami (najstarsze najpierw), do MAX_ATTEMPTS prób. */
export async function processPendingEvents(
  deadline: number,
  limit = 200,
): Promise<{ processed: number; failed: number; abandoned?: number; error?: string }> {
  const db = createServiceRoleClient()
  const { data, error } = await db
    .from('domain_events')
    .select('id, type, payload, done_handlers, attempts')
    .is('processed_at', null)
    .lt('attempts', MAX_ATTEMPTS)
    .lt('locked_until', new Date().toISOString())
    .lt('created_at', new Date(Date.now() - RETRY_AFTER_MS).toISOString())
    .order('created_at', { ascending: true })
    .limit(limit)
  if (error) {
    if (missingTable(error)) return { processed: 0, failed: 0 }
    console.error('[events] lista do ponowienia:', error.message)
    return { processed: 0, failed: 0, error: safeErrorText(error.message) }
  }
  let processed = 0
  let failed = 0
  for (const row of (data ?? []) as EventRow[]) {
    if (Date.now() > deadline) break
    const r = await dispatch(row)
    if (r.busy) continue
    processed++
    if (!r.ok) failed++
  }
  // Po MAX_ATTEMPTS próbach zdarzenia nikt już nie ponawia: przez tydzień zadanie jest z błędem (/nimda/bledy)
  const { count } = await db
    .from('domain_events')
    .select('id', { count: 'exact', head: true })
    .is('processed_at', null)
    .gte('attempts', MAX_ATTEMPTS)
    .gte('created_at', new Date(Date.now() - 7 * 86_400_000).toISOString())
  return {
    processed,
    failed,
    abandoned: count ?? 0,
    ...(count ? { error: `zdarzenia porzucone po ${MAX_ATTEMPTS} próbach: ${count}` } : {}),
  }
}

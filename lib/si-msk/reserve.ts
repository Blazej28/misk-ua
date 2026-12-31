import type { createServiceRoleClient } from '@/lib/supabase/server'
import { SI_LIMITS } from '@/lib/si-msk/scope'
import { aiBudgetExceededLimit } from '@/lib/ai/budget'

type Db = ReturnType<typeof createServiceRoleClient>

export type MiskaReservation = { ok: true; id: string } | { ok: false; reason: 'user' | 'company' | 'db' | 'global' }

/** Początek dzisiejszej doby (UTC) – od niego liczy się dzienny limit pytań. */
export function miskaDayStart(now = new Date()): string {
  const d = new Date(now)
  d.setUTCHours(0, 0, 0, 0)
  return d.toISOString()
}

/**
 * Rezerwuje jedno pytanie do MiSKi w dziennym limicie osoby i firmy (przegląd architektury F-06).
 * Sprawdzenie limitu i zapis wiersza ai_assistant_usage robi jedna funkcja w bazie (migracja 338),
 * więc równoległe pytania nie przekroczą limitu. Bez tej funkcji (przed migracją) – dawne liczenie i zapis.
 */
export async function reserveMiskaQuestion(
  supabase: Db,
  o: { companyId: string; userId: string; role: string | null; model: string; channel: 'app' | 'whatsapp' },
): Promise<MiskaReservation> {
  // Dzienny limit kosztu AI całej MiSK (AI_GLOBAL_DAILY_USD) obejmuje też MiSKę – sam limit pytań na firmę
  // nie zatrzyma kosztów przy wielu firmach z publicznej rejestracji.
  if ((await aiBudgetExceededLimit(null)) === 'global') return { ok: false, reason: 'global' }
  const since = miskaDayStart()
  const { data, error } = await supabase.rpc('reserve_miska_question', {
    p_company: o.companyId,
    p_user: o.userId,
    p_role: o.role,
    p_model: o.model,
    p_channel: o.channel,
    p_since: since,
    p_user_limit: SI_LIMITS.perUserPerDay,
    p_company_limit: SI_LIMITS.perCompanyPerDay,
  })
  if (!error) {
    const row = (Array.isArray(data) ? data[0] : data) as {
      usage_id: string | null
      user_used: number
      company_used: number
    } | null
    if (row?.usage_id) return { ok: true, id: row.usage_id }
    if (!row) return { ok: false, reason: 'db' }
    return { ok: false, reason: row.user_used >= SI_LIMITS.perUserPerDay ? 'user' : 'company' }
  }
  if (!missingFunction(error)) return { ok: false, reason: 'db' }
  return legacyReserve(supabase, o, since)
}

function missingFunction(e: { code?: string; message?: string }): boolean {
  return e.code === 'PGRST202' || e.code === '42883' || /reserve_miska_question/.test(e.message ?? '')
}

async function legacyReserve(
  supabase: Db,
  o: { companyId: string; userId: string; role: string | null; model: string; channel: 'app' | 'whatsapp' },
  since: string,
): Promise<MiskaReservation> {
  const [u, c] = await Promise.all([
    supabase
      .from('ai_assistant_usage')
      .select('id', { count: 'exact', head: true })
      .eq('user_id', o.userId)
      .gte('created_at', since),
    supabase
      .from('ai_assistant_usage')
      .select('id', { count: 'exact', head: true })
      .eq('company_id', o.companyId)
      .gte('created_at', since),
  ])
  if (u.error || c.error) return { ok: false, reason: 'db' }
  if ((u.count ?? 0) >= SI_LIMITS.perUserPerDay) return { ok: false, reason: 'user' }
  if ((c.count ?? 0) >= SI_LIMITS.perCompanyPerDay) return { ok: false, reason: 'company' }
  const { data, error } = await supabase
    .from('ai_assistant_usage')
    .insert({ company_id: o.companyId, user_id: o.userId, role: o.role, model: o.model, channel: o.channel })
    .select('id')
    .single()
  if (error || !data) return { ok: false, reason: 'db' }
  return { ok: true, id: data.id as string }
}

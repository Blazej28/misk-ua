import { createServiceRoleClient } from '@/lib/supabase/server'
import { isMissingTable } from '@/lib/db-missing'
import { safeErrorText } from '@/lib/security/safe-error'
import { checkStatus, type MfEnv } from './gateway'
import { NO_REFERENCE, submissionStatus } from './status-core'
import { isEdekSource, requestUpo } from '@/lib/edeklaracje/gateway'
import { ANNUAL_SOURCE, syncAnnualReturn } from '@/lib/edeklaracje/annual-server'
import { PERSONAL_SOURCE, syncPersonalReturn } from '@/lib/edeklaracje/personal-server'

type Supa = ReturnType<typeof createServiceRoleClient>

export interface SentSubmission {
  id: string
  source: string
  env: string
  reference_number: string | null
  upo?: string | null
  created_at?: string | null
}

/** Pyta MF o jedną wysyłkę i zapisuje wynik (PIT-4R / PIT-11 / CIT-8 – bramka e-Deklaracje, pliki JPK – e-dokumenty). */
export async function refreshSubmission(supabase: Supa, s: SentSubmission) {
  const ref = s.reference_number as string
  const st = isEdekSource(String(s.source))
    ? await requestUpo(s.env as MfEnv, ref).then(r => ({ code: r.status, description: r.description, upo: r.upo }))
    : await checkStatus(s.env as MfEnv, ref)
  const { status, error } = submissionStatus(String(s.source), st.code, s.created_at)
  const upo = st.upo ?? s.upo ?? null
  const { error: dbError } = await supabase
    .from('mf_submissions')
    .update({
      status,
      error,
      status_code: st.code,
      status_text: st.description,
      upo,
      updated_at: new Date().toISOString(),
    })
    .eq('id', s.id)
  if (dbError) throw new Error(dbError.message)
  if (s.source === ANNUAL_SOURCE) await syncAnnualReturn(supabase, s.id)
  if (s.source === PERSONAL_SOURCE) await syncPersonalReturn(supabase, s.id)
  return { status, code: st.code, description: error ?? st.description, hasUpo: !!upo }
}

/**
 * Samo sprawdzanie statusu wysłanych plików JPK i pobieranie UPO (bez klikania „Sprawdź status”).
 * Działa co godzinę (/api/cron/zdarzenia) i przy otwarciu okna wysyłki. Bierze wysyłki ze statusem „wysłano” z ostatnich 90 dni.
 * „Wysłano” bez numeru referencyjnego (dawne wpisy) to plik nieprzyjęty – zamyka je jako błąd, żeby dało się wysłać ponownie.
 */
export async function refreshSentSubmissions(opts: { deadline: number; companyId?: string; limit?: number }) {
  const supabase = createServiceRoleClient()
  let q = supabase
    .from('mf_submissions')
    .select('id, source, env, reference_number, upo, created_at')
    .eq('status', 'sent')
    .not('reference_number', 'is', null)
    .gte('created_at', new Date(Date.now() - 90 * 86_400_000).toISOString())
    .order('updated_at')
    .limit(opts.limit ?? 30)
  if (opts.companyId) q = q.eq('company_id', opts.companyId)
  const { data, error } = await q
  if (error) {
    if (isMissingTable(error)) return { checked: 0, done: 0, rejected: 0 }
    throw new Error(error.message)
  }
  let orphans = supabase
    .from('mf_submissions')
    .update({ status: 'error', error: NO_REFERENCE, updated_at: new Date().toISOString() })
    .eq('status', 'sent')
    .is('reference_number', null)
  if (opts.companyId) orphans = orphans.eq('company_id', opts.companyId)
  const { error: orphanError } = await orphans
  if (orphanError) console.error('refreshSentSubmissions: wpisy bez numeru', orphanError.message)
  let checked = 0
  let done = 0
  let rejected = 0
  for (const s of data ?? []) {
    if (Date.now() > opts.deadline) break
    try {
      const { status } = await refreshSubmission(supabase, s)
      checked++
      if (status === 'done') done++
      if (status === 'rejected') rejected++
    } catch (e) {
      console.error('refreshSentSubmissions', s.id, safeErrorText(e))
      // Na koniec kolejki, żeby wysyłka z błędem nie blokowała następnych
      await supabase
        .from('mf_submissions')
        .update({ updated_at: new Date().toISOString() })
        .eq('id', s.id)
        .eq('status', 'sent')
    }
  }
  return { checked, done, rejected }
}

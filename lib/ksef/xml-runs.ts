import { createServiceRoleClient } from '@/lib/supabase/server'
import { runXmlBackfill, XML_MAX_ATTEMPTS, type CompanyProgress } from '@/lib/ksef/xml-backfill'
import { startCronJob } from '@/lib/cron/self-call'
import { runPaidOnSpotBackfill } from '@/lib/invoicing/paid-on-spot'

/**
 * Przebiegi pobierania treści (XML) faktur zakupowych z KSeF (tabela ksef_xml_runs, migracja 090).
 * Jeden przebieg = kilka partii po ~4,5 min (limit funkcji Vercela to 300 s); każda partia zapisuje
 * postęp co ~3 s, a na końcu sama uruchamia następną przez /api/cron/ksef-xml?run=…&hop=….
 */
export const MAX_HOPS = 40
/** Bez sygnału życia przez tyle czasu przebieg uznajemy za przerwany (np. funkcja została zabita). */
export const STALE_MS = 120_000
const HOP_MS = 270_000

export type RunStatus = 'running' | 'stopping' | 'done' | 'stopped' | 'limited' | 'error'

export interface XmlRun {
  id: string
  trigger: string
  status: RunStatus
  started_at: string
  updated_at: string
  finished_at: string | null
  hop: number
  total_at_start: number
  downloaded: number
  failed: number
  current_company_id: string | null
  message: string | null
  companies: Record<string, CompanyProgress>
}

const isLive = (r: Pick<XmlRun, 'status' | 'updated_at'>) =>
  (r.status === 'running' || r.status === 'stopping') && Date.now() - Date.parse(r.updated_at) < STALE_MS

/** Przebiegi „running” bez sygnału życia oznacza jako przerwane. */
export async function closeStaleRuns() {
  const supabase = createServiceRoleClient()
  await supabase
    .from('ksef_xml_runs')
    .update({ status: 'error', finished_at: new Date().toISOString(), current_company_id: null, message: 'Przerwane: serwer przestał zgłaszać postęp' })
    .in('status', ['running', 'stopping'])
    .lt('updated_at', new Date(Date.now() - STALE_MS).toISOString())
}

export async function activeRun(): Promise<XmlRun | null> {
  const supabase = createServiceRoleClient()
  const { data } = await supabase
    .from('ksef_xml_runs')
    .select('*')
    .in('status', ['running', 'stopping'])
    .order('started_at', { ascending: false })
    .limit(1)
    .maybeSingle()
  return data && isLive(data as XmlRun) ? (data as XmlRun) : null
}

export async function remainingCount(): Promise<number> {
  const supabase = createServiceRoleClient()
  const { data: integrations } = await supabase
    .from('ksef_integrations')
    .select('company_id')
    .in('connection_status', ['connected', 'permissions_granted'])
  const ids = (integrations ?? []).map(i => i.company_id as string)
  if (!ids.length) return 0
  const { count } = await supabase
    .from('ksef_imported_invoices')
    .select('id', { count: 'exact', head: true })
    .in('company_id', ids)
    .eq('subject_type', 'Subject2')
    .is('xml_content', null)
    .not('ksef_number', 'is', null)
    .lt('xml_attempts', XML_MAX_ATTEMPTS)
  return count ?? 0
}

export async function createRun(trigger: string): Promise<XmlRun> {
  await closeStaleRuns()
  const supabase = createServiceRoleClient()
  const { data, error } = await supabase
    .from('ksef_xml_runs')
    .insert({ trigger, status: 'running', total_at_start: await remainingCount(), message: 'Start' })
    .select('*')
    .single()
  if (error) throw new Error(error.message)
  return data as XmlRun
}

export async function requestStop(): Promise<boolean> {
  const run = await activeRun()
  if (!run) return false
  const supabase = createServiceRoleClient()
  await supabase.from('ksef_xml_runs').update({ status: 'stopping', message: 'Zatrzymywanie…' }).eq('id', run.id).eq('status', 'running')
  return true
}

function merge(base: Record<string, CompanyProgress>, hop: Record<string, CompanyProgress>) {
  const out: Record<string, CompanyProgress> = {}
  for (const id of new Set([...Object.keys(base), ...Object.keys(hop)])) {
    const a = base[id]
    const b = hop[id]
    out[id] = {
      downloaded: (a?.downloaded ?? 0) + (b?.downloaded ?? 0),
      failed: (a?.failed ?? 0) + (b?.failed ?? 0),
      // limit i błąd połączenia: stan z bieżącej partii (w poprzedniej mógł już minąć)
      limited: b ? !!b.limited : !!a?.limited,
      error: b ? (b.error ?? null) : (a?.error ?? null),
    }
  }
  return out
}

/** Wszystko pobrane: oznacz faktury zapłacone gotówką/kartą i przypisz kategorie AI nowym fakturom. */
async function afterRun() {
  await runPaidOnSpotBackfill(Date.now() + 20_000).catch(e => console.error('[ksef-xml] paid-on-spot:', (e as Error).message))
  const secret = process.env.CRON_SECRET
  if (secret) await startCronJob('/api/cron/invoice-categories', secret)
}

/** Jedna partia przebiegu `runId` (do ~4,5 min); potem uruchamia następną albo kończy przebieg. */
export async function runHop(runId: string, hop: number): Promise<{ next: boolean; status: RunStatus }> {
  const supabase = createServiceRoleClient()
  const { data } = await supabase.from('ksef_xml_runs').select('*').eq('id', runId).maybeSingle()
  const run = data as XmlRun | null
  if (!run || (run.status !== 'running' && run.status !== 'stopping')) return { next: false, status: run?.status ?? 'error' }

  const finish = async (status: RunStatus, message: string, extra: Record<string, unknown> = {}) => {
    await supabase
      .from('ksef_xml_runs')
      .update({ status, message, finished_at: new Date().toISOString(), updated_at: new Date().toISOString(), current_company_id: null, ...extra })
      .eq('id', runId)
    return { next: false, status }
  }
  if (run.status === 'stopping') return finish('stopped', 'Zatrzymane ręcznie')

  await supabase
    .from('ksef_xml_runs')
    .update({ hop, updated_at: new Date().toISOString(), message: `Partia ${hop + 1}` })
    .eq('id', runId)

  let snapshot = { downloaded: run.downloaded, failed: run.failed, companies: run.companies ?? {} }
  try {
    const result = await runXmlBackfill(Date.now() + HOP_MS, {
      onProgress: async p => {
        snapshot = {
          downloaded: run.downloaded + p.downloaded,
          failed: run.failed + p.failed,
          companies: merge(run.companies ?? {}, p.companies),
        }
        const { data: upd } = await supabase
          .from('ksef_xml_runs')
          .update({ ...snapshot, current_company_id: p.current_company_id, updated_at: new Date().toISOString() })
          .eq('id', runId)
          .select('status')
          .maybeSingle()
        return upd?.status !== 'stopping'
      },
    })

    if (result.stopped) return finish('stopped', 'Zatrzymane ręcznie', snapshot)
    if (result.remaining === 0) {
      await finish('done', 'Wszystko pobrane', snapshot)
      await afterRun()
      return { next: false, status: 'done' }
    }
    if (!result.limited && result.downloaded > 0 && hop + 1 < MAX_HOPS) {
      const secret = process.env.CRON_SECRET
      const started = secret ? await startCronJob(`/api/cron/ksef-xml?run=${runId}&hop=${hop + 1}`, secret) : 'failed'
      if (started === 'failed') return finish('error', 'Nie udało się uruchomić kolejnej partii (brak CRON_SECRET albo blokada adresu)', snapshot)
      await supabase
        .from('ksef_xml_runs')
        .update({ ...snapshot, updated_at: new Date().toISOString(), message: `Partia ${hop + 2} startuje…` })
        .eq('id', runId)
      return { next: true, status: 'running' }
    }
    const msg = result.limited
      ? `Limit zapytań KSeF – zostało ${result.remaining}, reszta pobierze się w kolejnym przebiegu (w nocy albo ponownie za kilka minut)`
      : hop + 1 >= MAX_HOPS
        ? `Osiągnięto limit ${MAX_HOPS} partii – zostało ${result.remaining}, dokończy następny przebieg`
        : `Zostało ${result.remaining} faktur, których nie udało się pobrać w tej partii – zobacz błędy`
    await finish(result.limited ? 'limited' : 'done', msg, snapshot)
    await afterRun()
    return { next: false, status: result.limited ? 'limited' : 'done' }
  } catch (e) {
    return finish('error', `Błąd: ${(e as Error).message}`.slice(0, 500), snapshot)
  }
}

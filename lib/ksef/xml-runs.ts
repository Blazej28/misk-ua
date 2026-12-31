import { readChecked, readLogged } from '@/lib/supabase/checked'
import { APP_LOCALE, APP_TIME_ZONE } from '@/lib/country'
import { createServiceRoleClient } from '@/lib/supabase/server'
import {
  KSEF_NUMBER_PATTERN,
  runXmlBackfill,
  XML_MAX_ATTEMPTS,
  XML_SUBJECTS,
  type CompanyProgress,
} from '@/lib/ksef/xml-backfill'
import { ExportRateLimit, newExportState, restartExportState, runCompanyExport } from '@/lib/ksef/xml-export'
import { startCronJob } from '@/lib/cron/self-call'
import { runPaidOnSpotBackfill } from '@/lib/invoicing/paid-on-spot'

/**
 * Przebiegi pobierania treści (XML) faktur zakupowych i sprzedażowych z KSeF (tabela ksef_xml_runs, migracja 090).
 * Jeden przebieg = kilka partii po ~4,5 min (limit funkcji Vercela to 300 s); każda partia zapisuje
 * postęp co ~3 s, a na końcu sama uruchamia następną przez /api/cron/ksef-xml?run=…&hop=….
 */
export const MAX_HOPS = 40
/** Bez sygnału życia przez tyle czasu przebieg uznajemy za przerwany (np. funkcja została zabita). */
export const STALE_MS = 120_000
const HOP_MS = 270_000
/** Od ilu brakujących faktur po skończonym eksporcie zlecamy kolejną paczkę (mniej: pojedynczo) */
const RESTART_MIN = 10
const MAX_EXPORT_ROUNDS = 3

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
    .update({
      status: 'error',
      finished_at: new Date().toISOString(),
      current_company_id: null,
      message: 'Przerwane: serwer przestał zgłaszać postęp',
    })
    .in('status', ['running', 'stopping'])
    .lt('updated_at', new Date(Date.now() - STALE_MS).toISOString())
}

export async function activeRun(): Promise<XmlRun | null> {
  const supabase = createServiceRoleClient()
  const { data } = await readChecked(
    supabase
      .from('ksef_xml_runs')
      .select('*')
      .in('status', ['running', 'stopping'])
      .order('started_at', { ascending: false })
      .limit(1)
      .maybeSingle(),
  )
  return data && isLive(data as XmlRun) ? (data as XmlRun) : null
}

export async function remainingCount(): Promise<number> {
  const supabase = createServiceRoleClient()
  const { data: integrations } = await readChecked(
    supabase
      .from('ksef_integrations')
      .select('company_id')
      .in('connection_status', ['connected', 'permissions_granted']),
  )
  const ids = (integrations ?? []).map(i => i.company_id as string)
  if (!ids.length) return 0
  const { count } = await supabase
    .from('ksef_imported_invoices')
    .select('id', { count: 'exact', head: true })
    .in('company_id', ids)
    .in('subject_type', XML_SUBJECTS)
    .is('xml_content', null)
    .filter('ksef_number', 'match', KSEF_NUMBER_PATTERN)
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
  await supabase
    .from('ksef_xml_runs')
    .update({ status: 'stopping', message: 'Zatrzymywanie…' })
    .eq('id', run.id)
    .eq('status', 'running')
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

/** Po przebiegu: faktury zapłacone gotówką/kartą, kategorie AI, magazyn i ceny materiałów z nowych faktur. */
async function afterRun() {
  await runPaidOnSpotBackfill(Date.now() + 20_000).catch(e =>
    console.error('[ksef-xml] paid-on-spot:', (e as Error).message),
  )
  const secret = process.env.CRON_SECRET
  if (!secret) return
  // Kategorie AI (firmy z kategoriami branżowymi) oraz magazyn i ceny materiałów (firmy, które ich używają)
  await startCronJob('/api/cron/invoice-categories', secret)
  await startCronJob('/api/cron/purchase-scans', secret)
}

/** Firmy z integracją KSeF, którym brakuje treści faktur (z liczbą brakujących). */
/**
 * Uruchamia pobieranie treści faktur w tle (o ile już nie trwa). Zwraca true, gdy pobieranie trwa albo wystartowało.
 * Gdy przebieg już trwa, nowe faktury i tak wejdą do jego następnej partii (companiesMissing liczy się co partię).
 */
export async function startXmlFetch(trigger: string): Promise<boolean> {
  const active = await activeRun().catch(() => null)
  if (active) return true
  const secret = process.env.CRON_SECRET
  if (!secret) return false
  const r = await startCronJob(`/api/cron/ksef-xml?trigger=${encodeURIComponent(trigger)}`, secret).catch(
    () => 'failed' as const,
  )
  return r !== 'failed'
}

export interface CompanyXmlStatus {
  /** Faktury z numerem KSeF (zakupowe i sprzedażowe) */
  total: number
  /** Z pełną treścią (XML z pozycjami) */
  withXml: number
  /** Jeszcze do pobrania */
  missing: number
  /** KSeF nie oddał treści mimo prób */
  failed: number
  running: boolean
  note: string | null
}

/** Ile faktur firmy ma już pełną treść, a ile czeka (do paska postępu w oknie importu). */
export async function companyXmlStatus(companyId: string): Promise<CompanyXmlStatus> {
  const supabase = createServiceRoleClient()
  const base = () =>
    supabase
      .from('ksef_imported_invoices')
      .select('id', { count: 'exact', head: true })
      .eq('company_id', companyId)
      .in('subject_type', XML_SUBJECTS)
      .filter('ksef_number', 'match', KSEF_NUMBER_PATTERN)
  const [all, missing, failed, run] = await Promise.all([
    base(),
    base().is('xml_content', null).lt('xml_attempts', XML_MAX_ATTEMPTS),
    base().is('xml_content', null).gte('xml_attempts', XML_MAX_ATTEMPTS),
    activeRun().catch(() => null),
  ])
  const total = all.count ?? 0
  const m = missing.count ?? 0
  const f = failed.count ?? 0
  return {
    total,
    withXml: total - m - f,
    missing: m,
    failed: f,
    running: !!run,
    note: run?.companies?.[companyId]?.note ?? null,
  }
}

async function companiesMissing(): Promise<Map<string, number>> {
  const supabase = createServiceRoleClient()
  const { data: integrations } = await readChecked(
    supabase
      .from('ksef_integrations')
      .select('company_id')
      .in('connection_status', ['connected', 'permissions_granted']),
  )
  const out = new Map<string, number>()
  for (const i of integrations ?? []) {
    const id = String(i.company_id)
    const { count } = await supabase
      .from('ksef_imported_invoices')
      .select('id', { count: 'exact', head: true })
      .eq('company_id', id)
      .in('subject_type', XML_SUBJECTS)
      .is('xml_content', null)
      .filter('ksef_number', 'match', KSEF_NUMBER_PATTERN)
      .lt('xml_attempts', XML_MAX_ATTEMPTS)
    if ((count ?? 0) > 0) out.set(id, count ?? 0)
  }
  return out
}

const fmtHour = (iso: string) =>
  new Date(iso).toLocaleTimeString(APP_LOCALE, { hour: '2-digit', minute: '2-digit', timeZone: APP_TIME_ZONE })

/**
 * Jedna partia przebiegu `runId` (do ~4,5 min); potem uruchamia następną albo kończy przebieg.
 * 1) Eksport paczkowy KSeF dla każdej firmy (setki faktur naraz, limit 20 eksportów/h).
 * 2) Pozostałe faktury (np. eksport się nie udał) pojedynczo – tu KSeF pozwala na 16/min i 64/h na firmę.
 */
export async function runHop(runId: string, hop: number): Promise<{ next: boolean; status: RunStatus }> {
  const supabase = createServiceRoleClient()
  const deadline = Date.now() + HOP_MS
  const { data } = await readChecked(supabase.from('ksef_xml_runs').select('*').eq('id', runId).maybeSingle())
  const run = data as XmlRun | null
  if (!run || (run.status !== 'running' && run.status !== 'stopping'))
    return { next: false, status: run?.status ?? 'error' }

  const snap = {
    downloaded: run.downloaded,
    failed: run.failed,
    companies: { ...(run.companies ?? {}) } as Record<string, CompanyProgress>,
  }
  const finish = async (status: RunStatus, message: string) => {
    await supabase
      .from('ksef_xml_runs')
      .update({
        ...snap,
        status,
        message,
        finished_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
        current_company_id: null,
      })
      .eq('id', runId)
    return { next: false, status }
  }
  /** Zapis postępu; false = ktoś kliknął „Zatrzymaj”. */
  const save = async (current: string | null, message?: string) => {
    const { data: upd } = await readLogged(
      supabase
        .from('ksef_xml_runs')
        .update({
          ...snap,
          current_company_id: current,
          updated_at: new Date().toISOString(),
          ...(message ? { message } : {}),
        })
        .eq('id', runId)
        .select('status')
        .maybeSingle(),
    )
    return upd?.status !== 'stopping'
  }
  if (run.status === 'stopping') return finish('stopped', 'Zatrzymane ręcznie')

  try {
    await supabase
      .from('ksef_xml_runs')
      .update({ hop, updated_at: new Date().toISOString(), message: `Partia ${hop + 1}` })
      .eq('id', runId)
    const missing = await companiesMissing()
    if (!missing.size) {
      await finish('done', 'Wszystko pobrane')
      await afterRun()
      return { next: false, status: 'done' }
    }

    // Doszły nowe faktury (np. import w trakcie przebiegu), a eksport firmy już się skończył: paczką, nie pojedynczo
    for (const [companyId, n] of missing) {
      const cp = snap.companies[companyId]
      if (!cp?.export?.done || n <= RESTART_MIN || (cp.export_rounds ?? 0) >= MAX_EXPORT_ROUNDS) continue
      const st = await restartExportState(companyId, cp.export.packaged ?? 0)
      if (!st) continue
      cp.export = st
      cp.export_rounds = (cp.export_rounds ?? 0) + 1
      cp.note = `Nowe faktury (${n}) – zlecam kolejną paczkę`
    }

    // 1. Eksport paczkowy
    let stopped = false
    for (const companyId of missing.keys()) {
      if (Date.now() > deadline - 25_000 || stopped) break
      const cp = (snap.companies[companyId] ??= { downloaded: 0, failed: 0 })
      if (cp.export?.done || cp.export?.error) continue
      if (cp.retry_at && Date.parse(cp.retry_at) > Date.now()) continue
      cp.limited = false
      cp.retry_at = null
      const base = cp.downloaded
      const totalBase = snap.downloaded
      try {
        const r = await runCompanyExport(companyId, cp.export ?? newExportState(), deadline, {
          save: async (state, info) => {
            cp.export = state
            cp.note = info.note
            cp.downloaded = base + info.downloaded
            snap.downloaded = totalBase + info.downloaded
            return save(companyId, info.note)
          },
        })
        cp.export = r.state
        cp.downloaded = base + r.downloaded
        snap.downloaded = totalBase + r.downloaded
        if (r.state.done) cp.note = 'Paczki z KSeF pobrane'
        stopped = r.stopped
      } catch (e) {
        if (e instanceof ExportRateLimit) {
          cp.limited = true
          cp.retry_at = new Date(Date.now() + e.retryAfter * 1000).toISOString()
          cp.note = `Limit eksportu KSeF – wznowię o ${fmtHour(cp.retry_at)}`
        } else {
          const msg = (e as Error).message
          console.error('[ksef-xml] export', companyId, msg)
          cp.export = { ...(cp.export ?? newExportState()), error: msg }
          cp.note = `Eksport paczkowy nie zadziałał (${msg}) – pobieram pojedynczo`
        }
      }
      stopped = stopped || !(await save(null))
    }
    if (stopped) return finish('stopped', 'Zatrzymane ręcznie')

    // Firmy, których eksport jeszcze trwa albo czeka na limit, pomijamy przy pobieraniu pojedynczym
    const pending = [...missing.keys()].filter(id => {
      const ex = snap.companies[id]?.export
      return !ex || (!ex.done && !ex.error)
    })

    // 2. Pojedynczo: reszta (gdy został czas)
    let fallbackDownloaded = 0
    let fallbackLimited = false
    if (Date.now() < deadline - 30_000 && pending.length < missing.size) {
      const base = { downloaded: snap.downloaded, failed: snap.failed, companies: snap.companies }
      const result = await runXmlBackfill(deadline, {
        skip: pending,
        onProgress: async p => {
          snap.downloaded = base.downloaded + p.downloaded
          snap.failed = base.failed + p.failed
          snap.companies = mergeKeep(base.companies, p.companies)
          return save(p.current_company_id)
        },
      })
      fallbackDownloaded = result.downloaded
      fallbackLimited = result.limited || Object.values(snap.companies).some(c => c.limited)
      if (result.stopped) return finish('stopped', 'Zatrzymane ręcznie')
    }

    const remaining = await remainingCount()
    if (remaining === 0) {
      await finish('done', 'Wszystko pobrane')
      await afterRun()
      return { next: false, status: 'done' }
    }

    // Dalej: eksport jeszcze trwa (i nie czeka długo na limit) albo pojedyncze pobieranie idzie do przodu
    const soon = Date.now() + 5 * 60_000
    const exportActive = pending.some(id => {
      const c = snap.companies[id]
      return !c?.retry_at || Date.parse(c.retry_at) < soon
    })
    if ((exportActive || (fallbackDownloaded > 0 && !fallbackLimited)) && hop + 1 < MAX_HOPS) {
      const secret = process.env.CRON_SECRET
      if (!secret) return finish('error', 'Brak CRON_SECRET – nie mogę uruchomić kolejnej partii')
      await supabase
        .from('ksef_xml_runs')
        .update({ ...snap, updated_at: new Date().toISOString(), message: `Partia ${hop + 2} startuje…` })
        .eq('id', runId)
      const started = await startCronJob(`/api/cron/ksef-xml?run=${runId}&hop=${hop + 1}`, secret)
      if (started === 'failed') return finish('error', 'Nie udało się uruchomić kolejnej partii (blokada adresu)')
      return { next: true, status: 'running' }
    }

    const waits = Object.values(snap.companies)
      .map(c => c.retry_at)
      .filter((x): x is string => !!x && Date.parse(x) > Date.now())
      .sort()
    const limited = waits.length > 0 || fallbackLimited
    const msg = limited
      ? `Limit zapytań KSeF – zostało ${remaining}.${waits[0] ? ` Można ponowić po ${fmtHour(waits[waits.length - 1])}` : ''}, w nocy dokończy się samo`
      : hop + 1 >= MAX_HOPS
        ? `Osiągnięto limit ${MAX_HOPS} partii – zostało ${remaining}, dokończy następny przebieg`
        : `Zostało ${remaining} faktur, których KSeF nie oddał – zobacz błędy`
    await finish(limited ? 'limited' : 'done', msg)
    await afterRun()
    return { next: false, status: limited ? 'limited' : 'done' }
  } catch (e) {
    return finish('error', `Błąd: ${(e as Error).message}`.slice(0, 500))
  }
}

/** Liczniki z pobierania pojedynczego dodane do stanu przebiegu, bez gubienia stanu eksportu i notatek. */
function mergeKeep(base: Record<string, CompanyProgress>, hop: Record<string, CompanyProgress>) {
  const merged = merge(base, hop)
  for (const id of Object.keys(merged)) {
    merged[id] = { ...base[id], ...merged[id], retry_at: hop[id]?.retry_at ?? base[id]?.retry_at ?? null }
  }
  return merged
}

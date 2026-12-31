import type { SupabaseClient } from '@supabase/supabase-js'
import { after } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { knowledgeClient, knowledgeDbConfigured } from '@/lib/kompendium/db'
import { safeErrorText } from '@/lib/security/safe-error'
import {
  computeSizeFromMemory,
  computeSizeFromSharedBuffers,
  cpuPct,
  hostMetrics,
  nextComputeSize,
  parsePrometheus,
  pctOf,
  peak,
  projectWarnings,
  speedStat,
  type HostMetrics,
  type SpeedStat,
  type Warning,
} from './metrics-core'

/**
 * Serwery i bazy MiSK PL (firma MiSK → „Serwery i bazy”, /misk/infrastruktura):
 *  - stan na teraz: metryki serwera z Supabase (/customer/v1/privileged/metrics, Basic service_role:klucz
 *    tajny) + misk_infra_db_stats() (rozmiar bazy, największe tabele i indeksy) + czas odpowiedzi bazy,
 *  - historia: misk_infra_samples zapisywane co 15 minut przez /api/cron/infrastruktura (szczyty 24 h i 7 dni),
 *  - prędkość: odpowiedzi MiSKi (miska_conversations.response_ms) i wyszukiwanie w kompendium (misk_speed_samples).
 * Bazy: misk-pl-eu (klienci) i misk-pl-wiedza (kompendium). Stara baza w USA jest wycofana – nie pokazujemy jej.
 */

export interface InfraProject {
  key: 'klienci' | 'wiedza'
  label: string
  name: string
  ref: string | null
  url: string
  secret: string
  client: () => SupabaseClient
  /** Najlżejsze zapytanie do pomiaru czasu odpowiedzi bazy (jeden wiersz z małej kolumny) */
  ping: { table: string; column: string }
}

const refOf = (url: string) => url.match(/^https:\/\/([a-z0-9]+)\.supabase\.co/)?.[1] ?? null

export function infraProjects(): InfraProject[] {
  const out: InfraProject[] = []
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL
  const secret = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY
  if (url && secret)
    out.push({
      key: 'klienci',
      label: 'Baza klientów',
      name: 'misk-pl-eu',
      ref: refOf(url),
      url,
      secret,
      client: createServiceRoleClient,
      ping: { table: 'misk_infra_samples', column: 'id' },
    })
  if (knowledgeDbConfigured())
    out.push({
      key: 'wiedza',
      label: 'Baza wiedzy (kompendium)',
      name: 'misk-pl-wiedza',
      ref: refOf(process.env.KOMPENDIUM_SUPABASE_URL!),
      url: process.env.KOMPENDIUM_SUPABASE_URL!,
      secret: process.env.KOMPENDIUM_SUPABASE_SECRET_KEY!,
      client: knowledgeClient,
      ping: { table: 'law_acts', column: 'eli' },
    })
  return out
}

/** Zapis czasu jednej operacji (np. wyszukiwania w kompendium). Nigdy nie psuje operacji – błąd tylko w logach. */
export async function recordSpeed(kind: string, ms: number, ok = true, detail?: Record<string, unknown>) {
  try {
    const { error } = await createServiceRoleClient()
      .from('misk_speed_samples')
      .insert({ kind, ms: Math.round(ms), ok, detail: detail ?? null })
    if (error && !/misk_speed_samples|schema cache/.test(error.message))
      console.warn('[infra] zapis pomiaru prędkości:', error.message)
  } catch (e) {
    console.warn('[infra] zapis pomiaru prędkości:', safeErrorText(e))
  }
}

/** Zapis pomiaru po wysłaniu odpowiedzi (nie wydłuża odpowiedzi); poza żądaniem – od razu. */
export function recordSpeedLater(kind: string, ms: number, ok = true, detail?: Record<string, unknown>) {
  const run = () => recordSpeed(kind, ms, ok, detail)
  try {
    after(run)
  } catch {
    void run()
  }
}

async function fetchMetrics(p: InfraProject): Promise<{ host: HostMetrics | null; error: string | null }> {
  try {
    const res = await fetch(`${p.url.replace(/\/$/, '')}/customer/v1/privileged/metrics`, {
      headers: { Authorization: `Basic ${Buffer.from(`service_role:${p.secret}`).toString('base64')}` },
      cache: 'no-store',
      signal: AbortSignal.timeout(10_000),
    })
    if (!res.ok) return { host: null, error: `metryki Supabase: HTTP ${res.status}` }
    return { host: hostMetrics(parsePrometheus(await res.text())), error: null }
  } catch (e) {
    return { host: null, error: `metryki Supabase: ${safeErrorText(e)}` }
  }
}

export interface DbTable {
  name: string
  total_bytes: number
  table_bytes: number
  index_bytes: number
  rows: number
}
export interface DbIndex {
  name: string
  table: string
  method: string
  bytes: number
}
export interface DbStats {
  database: string
  db_bytes: number
  pg_version: string
  max_connections: number
  connections: number
  active_connections: number
  shared_buffers_bytes: number
  effective_cache_size_bytes: number
  work_mem_bytes: number
  maintenance_work_mem_bytes: number
  cache_hit_pct: number | null
  tables: DbTable[]
  indexes: DbIndex[]
}

async function fetchDbStats(p: InfraProject): Promise<{ stats: DbStats | null; error: string | null }> {
  try {
    const { data, error } = await p.client().rpc('misk_infra_db_stats')
    if (error) return { stats: null, error: `parametry bazy: ${error.message}` }
    return { stats: data as DbStats, error: null }
  } catch (e) {
    return { stats: null, error: `parametry bazy: ${safeErrorText(e)}` }
  }
}

/** Czas odpowiedzi bazy na najprostsze pytanie (nie na misk_infra_db_stats, która sama liczy ok. 0,2 s). */
async function pingDb(p: InfraProject): Promise<{ ping_ms: number | null; error: string | null }> {
  const t0 = Date.now()
  try {
    const { error } = await p.client().from(p.ping.table).select(p.ping.column).limit(1)
    return { ping_ms: Date.now() - t0, error: error ? `odpowiedź bazy: ${error.message}` : null }
  } catch (e) {
    return { ping_ms: null, error: `odpowiedź bazy: ${safeErrorText(e)}` }
  }
}

interface SampleRow {
  project: string
  measured_at: string
  metrics_ok: boolean
  error: string | null
  db_bytes: number | null
  disk_total_bytes: number | null
  disk_avail_bytes: number | null
  mem_total_bytes: number | null
  mem_avail_bytes: number | null
  cpu_count: number | null
  cpu_busy_seconds: number | null
  cpu_total_seconds: number | null
  cpu_pct: number | null
  load1: number | null
  load5: number | null
  load15: number | null
  connections: number | null
  max_connections: number | null
  ping_ms: number | null
}

const SAMPLE_COLS =
  'project, measured_at, metrics_ok, error, db_bytes, disk_total_bytes, disk_avail_bytes, mem_total_bytes, mem_avail_bytes, cpu_count, cpu_busy_seconds, cpu_total_seconds, cpu_pct, load1, load5, load15, connections, max_connections, ping_ms'

async function lastSample(db: SupabaseClient, project: string): Promise<SampleRow | null> {
  const { data } = await db
    .from('misk_infra_samples')
    .select(SAMPLE_COLS)
    .eq('project', project)
    .eq('metrics_ok', true)
    .order('measured_at', { ascending: false })
    .limit(1)
    .maybeSingle()
  return (data as SampleRow | null) ?? null
}

/**
 * Pomiar jednej bazy teraz (bez zapisu). `full` = z misk_infra_db_stats (największe tabele i indeksy – ekran). Pomiar
 * co 15 minut zapisuje tylko rozmiar bazy i połączenia, a te są już w metrykach serwera; funkcja (najdroższe zapytanie
 * w bazie, przegląda rozmiar każdej tabeli i indeksu) jest wtedy potrzebna tylko, gdy metryk albo limitu połączeń brak.
 */
async function measure(p: InfraProject, prev: SampleRow | null, full: boolean) {
  const [m, ping, first] = await Promise.all([fetchMetrics(p), pingDb(p), full ? fetchDbStats(p) : null])
  const h = m.host
  const enough = h?.db_bytes != null && h.connections != null && prev?.max_connections != null
  const d = first ?? (enough ? { stats: null, error: null } : await fetchDbStats(p))
  const row: SampleRow = {
    project: p.name,
    measured_at: new Date().toISOString(),
    metrics_ok: !!h,
    error: [m.error, ping.error, d.error].filter(Boolean).join('; ') || null,
    db_bytes: d.stats?.db_bytes ?? h?.db_bytes ?? null,
    disk_total_bytes: h?.disk_total_bytes ?? null,
    disk_avail_bytes: h?.disk_avail_bytes ?? null,
    mem_total_bytes: h?.mem_total_bytes ?? null,
    mem_avail_bytes: h?.mem_avail_bytes ?? null,
    cpu_count: h?.cpu_count ?? null,
    cpu_busy_seconds: h?.cpu_busy_seconds ?? null,
    cpu_total_seconds: h?.cpu_total_seconds ?? null,
    cpu_pct: h ? cpuPct(prev, h) : null,
    load1: h?.load1 ?? null,
    load5: h?.load5 ?? null,
    load15: h?.load15 ?? null,
    connections: d.stats?.connections ?? h?.connections ?? null,
    max_connections: d.stats?.max_connections ?? prev?.max_connections ?? null,
    ping_ms: ping.ping_ms,
  }
  return { row, stats: d.stats }
}

const RETENTION_DAYS = 90

/** Cron co 15 minut: zapis stanu każdej bazy i sprzątanie pomiarów starszych niż 90 dni. */
export async function sampleInfrastructure() {
  const db = createServiceRoleClient()
  const results: Record<string, string> = {}
  // Raz na godzinę pełny pomiar (rozmiar i limit połączeń prosto z bazy), w pozostałych tylko metryki serwera
  const full = new Date().getUTCMinutes() < 15
  for (const p of infraProjects()) {
    const prev = await lastSample(db, p.name)
    const { row } = await measure(p, prev, full)
    const { error } = await db.from('misk_infra_samples').insert(row)
    if (error) throw new Error(`zapis pomiaru ${p.name}: ${error.message}`)
    results[p.name] = row.error ? `częściowo: ${row.error}` : 'ok'
    if (row.ping_ms != null) await recordSpeed(`baza:${p.key}`, row.ping_ms, !row.error)
  }
  const cutoff = new Date(Date.now() - RETENTION_DAYS * 86_400_000).toISOString()
  await db.from('misk_infra_samples').delete().lt('measured_at', cutoff)
  await db.from('misk_speed_samples').delete().lt('created_at', cutoff)
  return { ok: true, projects: results }
}

export interface ProjectReport {
  key: string
  label: string
  name: string
  ref: string | null
  now: SampleRow
  compute: { name: string; ramGb: number; cpu: string; source: 'metryki' | 'ustawienia bazy' } | null
  next_compute: { name: string; ramGb: number } | null
  mem_used_pct: number | null
  disk_used_pct: number | null
  peaks: {
    h24: {
      mem_used_pct: number | null
      cpu_pct: number | null
      load1: number | null
      connections: number | null
      ping_ms: number | null
    }
    d7: {
      mem_used_pct: number | null
      cpu_pct: number | null
      load1: number | null
      connections: number | null
      ping_ms: number | null
    }
  }
  growth_7d_bytes: number | null
  history: { t: string; mem: number | null; cpu: number | null; db: number | null }[]
  stats: DbStats | null
  warnings: Warning[]
  samples_24h: number
}

const memPct = (r: Pick<SampleRow, 'mem_total_bytes' | 'mem_avail_bytes'>) =>
  r.mem_total_bytes != null && r.mem_avail_bytes != null
    ? pctOf(r.mem_total_bytes - r.mem_avail_bytes, r.mem_total_bytes)
    : null

function peaksOf(rows: SampleRow[]) {
  return {
    mem_used_pct: peak(rows, memPct),
    cpu_pct: peak(rows, r => r.cpu_pct),
    load1: peak(rows, r => r.load1),
    connections: peak(rows, r => r.connections),
    ping_ms: peak(rows, r => r.ping_ms),
  }
}

export interface SpeedReport {
  miska: {
    app: { h24: SpeedStat; d7: SpeedStat }
    whatsapp: { h24: SpeedStat; d7: SpeedStat }
    ai: { h24: SpeedStat; d7: SpeedStat }
  }
  kinds: {
    kind: string
    label: string
    h24: SpeedStat
    d7: SpeedStat
    parts?: Record<string, { p50: number | null; p95: number | null }>
  }[]
}

const KIND_LABELS: Record<string, string> = {
  kompendium: 'Wyszukiwanie w kompendium (razem)',
  'baza:klienci': 'Odpowiedź bazy klientów (pomiar co 15 min)',
  'baza:wiedza': 'Odpowiedź bazy wiedzy (pomiar co 15 min)',
}

async function speedReport(db: SupabaseClient, now: number): Promise<SpeedReport> {
  const since7 = new Date(now - 7 * 86_400_000).toISOString()
  const since24 = now - 86_400_000
  // Supabase oddaje najwyżej 1000 wierszy na zapytanie – dlatego każdy rodzaj pomiaru osobno (najnowsze 1000)
  const [conv, kindRows] = await Promise.all([
    db
      .from('miska_conversations')
      .select('channel, route, status, response_ms, created_at')
      .gte('created_at', since7)
      .not('response_ms', 'is', null)
      .order('created_at', { ascending: false })
      .limit(1000),
    db.from('misk_speed_samples').select('kind').gte('created_at', since7).limit(1000),
  ])
  const kindNames = [
    ...new Set([...Object.keys(KIND_LABELS), ...((kindRows.data ?? []) as { kind: string }[]).map(r => r.kind)]),
  ]
  const perKind = await Promise.all(
    kindNames.map(kind =>
      db
        .from('misk_speed_samples')
        .select('kind, ms, ok, detail, created_at')
        .eq('kind', kind)
        .gte('created_at', since7)
        .order('created_at', { ascending: false })
        .limit(1000),
    ),
  )
  type C = { channel: string; route: string | null; status: string | null; response_ms: number; created_at: string }
  const c = ((conv.data ?? []) as C[]).map(r => ({ ...r, ms: r.response_ms, ok: r.status !== 'error' }))
  const split = (rows: typeof c) => ({
    h24: speedStat(rows.filter(r => Date.parse(r.created_at) >= since24)),
    d7: speedStat(rows),
  })
  type S = { kind: string; ms: number; ok: boolean; detail: Record<string, number> | null; created_at: string }
  const s = perKind.flatMap(r => (r.data ?? []) as S[])
  const kinds = kindNames
  return {
    miska: {
      app: split(c.filter(r => r.channel === 'app')),
      whatsapp: split(c.filter(r => r.channel === 'whatsapp')),
      ai: split(c.filter(r => r.route === 'miska')),
    },
    kinds: kinds.map(kind => {
      const rows = s.filter(r => r.kind === kind)
      const parts: Record<string, { p50: number | null; p95: number | null }> = {}
      for (const key of new Set(rows.flatMap(r => Object.keys(r.detail ?? {})))) {
        const st = speedStat(rows.map(r => ({ ms: typeof r.detail?.[key] === 'number' ? r.detail[key] : null })))
        parts[key] = { p50: st.p50, p95: st.p95 }
      }
      return {
        kind,
        label: KIND_LABELS[kind] ?? kind,
        h24: speedStat(rows.filter(r => Date.parse(r.created_at) >= since24)),
        d7: speedStat(rows),
        ...(Object.keys(parts).length ? { parts } : {}),
      }
    }),
  }
}

/** Raport dla ekranu: stan na teraz (pomiar na żywo), szczyty z historii, prędkość. */
export async function infrastructureReport() {
  const db = createServiceRoleClient()
  const now = Date.now()
  const since7 = new Date(now - 7 * 86_400_000).toISOString()
  let historyMissing = false
  // Obie bazy i prędkość naraz – każda z metryk potrafi czekać kilka sekund
  const readProject = async (p: InfraProject): Promise<ProjectReport> => {
    const hist = await db
      .from('misk_infra_samples')
      .select(SAMPLE_COLS)
      .eq('project', p.name)
      .gte('measured_at', since7)
      .order('measured_at', { ascending: true })
      .limit(1000)
    if (hist.error) historyMissing = true
    const rows = ((hist.data ?? []) as SampleRow[]).filter(r => r.metrics_ok || r.db_bytes != null)
    const prev = [...rows].reverse().find(r => r.metrics_ok) ?? null
    const { row, stats } = await measure(p, prev, true)
    const rows24 = rows.filter(r => Date.parse(r.measured_at) >= now - 86_400_000)
    const fromMem = computeSizeFromMemory(row.mem_total_bytes)
    const fromSb = computeSizeFromSharedBuffers(stats?.shared_buffers_bytes)
    const compute = fromMem
      ? { ...fromMem, source: 'metryki' as const }
      : fromSb
        ? { ...fromSb, source: 'ustawienia bazy' as const }
        : null
    const next = nextComputeSize(compute?.name)
    const mem = memPct(row)
    const disk =
      row.disk_total_bytes != null && row.disk_avail_bytes != null
        ? pctOf(row.disk_total_bytes - row.disk_avail_bytes, row.disk_total_bytes)
        : null
    const firstDb = rows.find(r => r.db_bytes != null)?.db_bytes ?? null
    const vector = (stats?.indexes ?? []).filter(i => i.method === 'hnsw' || i.method === 'ivfflat')
    const p24 = peaksOf(rows24)
    const report: ProjectReport = {
      key: p.key,
      label: p.label,
      name: p.name,
      ref: p.ref,
      now: row,
      compute,
      next_compute: next ? { name: next.name, ramGb: next.ramGb } : null,
      mem_used_pct: mem,
      disk_used_pct: disk,
      peaks: { h24: p24, d7: peaksOf(rows) },
      growth_7d_bytes: firstDb != null && row.db_bytes != null ? row.db_bytes - firstDb : null,
      history: rows.map(r => ({ t: r.measured_at, mem: memPct(r), cpu: r.cpu_pct, db: r.db_bytes })),
      stats,
      warnings: [],
      samples_24h: rows24.length,
    }
    report.warnings = projectWarnings({
      label: `${p.label} (${p.name})`,
      compute,
      mem_used_pct: mem,
      mem_used_pct_max24: p24.mem_used_pct,
      cpu_pct: row.cpu_pct,
      cpu_pct_max24: p24.cpu_pct,
      load1: row.load1,
      cpu_count: row.cpu_count,
      disk_used_pct: disk,
      db_bytes: row.db_bytes,
      disk_total_bytes: row.disk_total_bytes,
      connections: row.connections,
      max_connections: row.max_connections,
      largest_vector_index_bytes: vector.length ? Math.max(...vector.map(i => i.bytes)) : null,
      mem_total_bytes: row.mem_total_bytes ?? (compute ? compute.ramGb * 1024 ** 3 : null),
    })
    return report
  }
  const [projects, speed] = await Promise.all([
    Promise.all(infraProjects().map(readProject)),
    speedReport(db, now).catch(e => {
      console.error('[infra] prędkość:', safeErrorText(e))
      return null
    }),
  ])
  return {
    measured_at: new Date(now).toISOString(),
    projects,
    speed,
    total_db_bytes: projects.reduce((a, p) => a + (p.now.db_bytes ?? 0), 0),
    history_missing: historyMissing,
  }
}

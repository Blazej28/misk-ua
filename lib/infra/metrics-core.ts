import { round2 } from '@/lib/utils'
import { APP_LOCALE } from '@/lib/country'

/**
 * Serwery i bazy (firma MiSK → „Serwery i bazy”): czyste funkcje bez sieci i bazy – odczyt metryk Supabase
 * (format Prometheus z /customer/v1/privileged/metrics), wielkość serwera, progi ostrzeżeń, percentyle.
 * Serwer: lib/infra/server.ts. Testy: tests/infra-metrics.test.ts.
 */

export interface PromSample {
  name: string
  labels: Record<string, string>
  value: number
}

/** Tekst Prometheusa → lista próbek (bez komentarzy # HELP / # TYPE). */
export function parsePrometheus(text: string): PromSample[] {
  const out: PromSample[] = []
  for (const raw of text.split('\n')) {
    const line = raw.trim()
    if (!line || line.startsWith('#')) continue
    const m = line.match(/^([a-zA-Z_:][a-zA-Z0-9_:]*)(\{(.*)\})?\s+(\S+)/)
    if (!m) continue
    const labels: Record<string, string> = {}
    if (m[3]) {
      const re = /([a-zA-Z_][a-zA-Z0-9_]*)="((?:[^"\\]|\\.)*)"/g
      let l: RegExpExecArray | null
      while ((l = re.exec(m[3]))) labels[l[1]] = l[2].replace(/\\(.)/g, '$1')
    }
    const value = Number(m[4])
    if (!Number.isFinite(value)) continue
    out.push({ name: m[1], labels, value })
  }
  return out
}

export interface HostMetrics {
  mem_total_bytes: number | null
  mem_avail_bytes: number | null
  disk_total_bytes: number | null
  disk_avail_bytes: number | null
  cpu_count: number | null
  /** liczniki od startu serwera (sekundy pracy procesora); % liczymy z różnicy dwóch pomiarów */
  cpu_busy_seconds: number | null
  cpu_total_seconds: number | null
  load1: number | null
  load5: number | null
  load15: number | null
  /** baza danych z metryk (gdy jest), połączenia i limit połączeń */
  db_bytes: number | null
  connections: number | null
}

const first = (s: PromSample[], name: string, pick?: (x: PromSample) => boolean) =>
  s.find(x => x.name === name && (!pick || pick(x)))?.value ?? null

/** Dysk bazy: system plików z danymi Postgresa (/data), inaczej największy prawdziwy dysk. */
function diskOf(samples: PromSample[]): { total: number | null; avail: number | null } {
  const sizes = samples.filter(
    s => s.name === 'node_filesystem_size_bytes' && !/tmpfs|overlay|squashfs/.test(s.labels.fstype ?? ''),
  )
  if (!sizes.length) return { total: null, avail: null }
  const data = sizes.find(s => s.labels.mountpoint === '/data') ?? [...sizes].sort((a, b) => b.value - a.value)[0]
  const avail = first(
    samples,
    'node_filesystem_avail_bytes',
    s => s.labels.mountpoint === data.labels.mountpoint && s.labels.device === data.labels.device,
  )
  return { total: data.value, avail }
}

export function hostMetrics(samples: PromSample[]): HostMetrics {
  const cpu = samples.filter(s => s.name === 'node_cpu_seconds_total')
  const cpus = new Set(cpu.map(s => s.labels.cpu)).size
  const total = cpu.reduce((a, s) => a + s.value, 0)
  const idle = cpu.filter(s => s.labels.mode === 'idle' || s.labels.mode === 'iowait').reduce((a, s) => a + s.value, 0)
  const disk = diskOf(samples)
  const dbSizes = samples.filter(s => s.name === 'pg_database_size_bytes' || s.name === 'pg_database_size_mb')
  const db = dbSizes.find(s => (s.labels.datname ?? s.labels.database) === 'postgres') ?? null
  const backends = samples.filter(s => s.name === 'pg_stat_database_num_backends')
  return {
    mem_total_bytes: first(samples, 'node_memory_MemTotal_bytes'),
    mem_avail_bytes: first(samples, 'node_memory_MemAvailable_bytes'),
    disk_total_bytes: disk.total,
    disk_avail_bytes: disk.avail,
    cpu_count: cpus || null,
    cpu_busy_seconds: cpu.length ? total - idle : null,
    cpu_total_seconds: cpu.length ? total : null,
    load1: first(samples, 'node_load1'),
    load5: first(samples, 'node_load5'),
    load15: first(samples, 'node_load15'),
    db_bytes: db ? (db.name.endsWith('_mb') ? db.value * 1024 * 1024 : db.value) : null,
    connections: backends.length ? backends.reduce((a, s) => a + s.value, 0) : null,
  }
}

/** Zajętość procesora (%) między dwoma pomiarami liczników; null, gdy brak poprzedniego albo serwer wstał od nowa. */
export function cpuPct(
  prev: { cpu_busy_seconds: number | null; cpu_total_seconds: number | null } | null | undefined,
  cur: { cpu_busy_seconds: number | null; cpu_total_seconds: number | null },
): number | null {
  if (!prev || prev.cpu_busy_seconds == null || prev.cpu_total_seconds == null) return null
  if (cur.cpu_busy_seconds == null || cur.cpu_total_seconds == null) return null
  const dt = cur.cpu_total_seconds - prev.cpu_total_seconds
  const db = cur.cpu_busy_seconds - prev.cpu_busy_seconds
  if (dt <= 0 || db < 0) return null
  return round2(Math.min(100, Math.max(0, (100 * db) / dt)))
}

/** Wielkości serwera Supabase (compute) – pamięć RAM i procesor wg cennika Supabase. */
export const COMPUTE_SIZES: { name: string; ramGb: number; cpu: string }[] = [
  { name: 'Nano', ramGb: 0.5, cpu: '2 rdzenie współdzielone' },
  { name: 'Micro', ramGb: 1, cpu: '2 rdzenie współdzielone' },
  { name: 'Small', ramGb: 2, cpu: '2 rdzenie współdzielone' },
  { name: 'Medium', ramGb: 4, cpu: '2 rdzenie współdzielone' },
  { name: 'Large', ramGb: 8, cpu: '2 rdzenie dedykowane' },
  { name: 'XL', ramGb: 16, cpu: '4 rdzenie dedykowane' },
  { name: '2XL', ramGb: 32, cpu: '8 rdzeni dedykowanych' },
  { name: '4XL', ramGb: 64, cpu: '16 rdzeni dedykowanych' },
  { name: '8XL', ramGb: 128, cpu: '32 rdzenie dedykowane' },
  { name: '12XL', ramGb: 192, cpu: '48 rdzeni dedykowanych' },
  { name: '16XL', ramGb: 256, cpu: '64 rdzenie dedykowane' },
]

const GB = 1024 ** 3

/** Wielkość serwera z pamięci (MemTotal jest trochę mniejsze od nominalnej – bierzemy najbliższą większą). */
export function computeSizeFromMemory(memTotalBytes: number | null | undefined) {
  if (!memTotalBytes || memTotalBytes <= 0) return null
  const gb = memTotalBytes / GB
  return COMPUTE_SIZES.find(c => gb <= c.ramGb * 1.05) ?? COMPUTE_SIZES[COMPUTE_SIZES.length - 1]
}

/** Następna wielkość (podpowiedź „zwiększ do …”). */
export function nextComputeSize(name: string | null | undefined) {
  const i = COMPUTE_SIZES.findIndex(c => c.name === name)
  return i >= 0 && i < COMPUTE_SIZES.length - 1 ? COMPUTE_SIZES[i + 1] : null
}

/** Wielkość serwera z ustawień Postgresa (shared_buffers = ok. 1/4 pamięci), gdy metryki są niedostępne. */
export function computeSizeFromSharedBuffers(bytes: number | null | undefined) {
  if (!bytes || bytes <= 0) return null
  return computeSizeFromMemory(bytes * 4)
}

export type Level = 'ok' | 'uwaga' | 'alarm'

/** Progi: od 70% „uwaga”, od 85% „alarm” (trzeba zwiększyć). */
export const WARN_PCT = 70
export const ALARM_PCT = 85

export function levelOf(pct: number | null | undefined, warn = WARN_PCT, alarm = ALARM_PCT): Level {
  if (pct == null || !Number.isFinite(pct)) return 'ok'
  return pct >= alarm ? 'alarm' : pct >= warn ? 'uwaga' : 'ok'
}

export const pctOf = (used: number | null | undefined, total: number | null | undefined): number | null =>
  used == null || !total || total <= 0 ? null : round2((100 * used) / total)

export interface Warning {
  level: Exclude<Level, 'ok'>
  text: string
}

export interface ProjectView {
  label: string
  compute: { name: string; ramGb: number; cpu: string } | null
  mem_used_pct: number | null
  mem_used_pct_max24: number | null
  cpu_pct: number | null
  cpu_pct_max24: number | null
  load1: number | null
  cpu_count: number | null
  disk_used_pct: number | null
  db_bytes: number | null
  disk_total_bytes: number | null
  connections: number | null
  max_connections: number | null
  largest_vector_index_bytes: number | null
  mem_total_bytes: number | null
}

const mb = (b: number) => `${Math.round(b / 1024 / 1024).toLocaleString(APP_LOCALE)} MB`

/** Ostrzeżenia dla jednej bazy: co jest na granicy i co zwiększyć. */
export function projectWarnings(p: ProjectView): Warning[] {
  const out: Warning[] = []
  const next = nextComputeSize(p.compute?.name)
  const up = next ? ` Zwiększ serwer do ${next.name} (${next.ramGb} GB RAM).` : ''
  const memPeak = Math.max(p.mem_used_pct ?? 0, p.mem_used_pct_max24 ?? 0)
  const memLvl = levelOf(memPeak, 80, 92)
  if (memLvl !== 'ok')
    out.push({ level: memLvl, text: `${p.label}: pamięć zajęta do ${memPeak.toFixed(0)}% (szczyt z 24 h).${up}` })
  const cpuPeak = Math.max(p.cpu_pct ?? 0, p.cpu_pct_max24 ?? 0)
  const cpuLvl = levelOf(cpuPeak)
  if (cpuLvl !== 'ok')
    out.push({ level: cpuLvl, text: `${p.label}: procesor zajęty do ${cpuPeak.toFixed(0)}% (szczyt z 24 h).${up}` })
  if (p.load1 != null && p.cpu_count && p.load1 > p.cpu_count * 1.5)
    out.push({
      level: 'uwaga',
      text: `${p.label}: kolejka zadań ${p.load1.toFixed(1)} przy ${p.cpu_count} rdzeniach – serwer nie nadąża.`,
    })
  const diskLvl = levelOf(p.disk_used_pct)
  if (diskLvl !== 'ok')
    out.push({
      level: diskLvl,
      text: `${p.label}: dysk zajęty w ${p.disk_used_pct!.toFixed(0)}%. Supabase powiększa dysk sam (co najmniej 6 h przerwy między powiększeniami), ale przy szybkim wzroście powiększ go ręcznie w ustawieniach projektu.`,
    })
  const conLvl = levelOf(pctOf(p.connections, p.max_connections))
  if (conLvl !== 'ok')
    out.push({
      level: conLvl,
      text: `${p.label}: połączenia ${p.connections} z ${p.max_connections}. Limit połączeń rośnie z wielkością serwera.${up}`,
    })
  if (p.largest_vector_index_bytes && p.mem_total_bytes) {
    const share = p.largest_vector_index_bytes / p.mem_total_bytes
    if (share >= 0.5)
      out.push({
        level: share >= 0.8 ? 'alarm' : 'uwaga',
        text: `${p.label}: indeks wektorowy ma ${mb(p.largest_vector_index_bytes)} przy ${mb(p.mem_total_bytes)} pamięci – wyszukiwanie po znaczeniu zwalnia, gdy indeks nie mieści się w pamięci. Zmniejsz wektory albo zwiększ serwer.${up}`,
      })
  }
  return out
}

/** Percentyl (0–100) z listy liczb, metodą najbliższego rzędu. */
export function percentile(values: number[], p: number): number | null {
  const v = values.filter(Number.isFinite).sort((a, b) => a - b)
  if (!v.length) return null
  const idx = Math.min(v.length - 1, Math.max(0, Math.ceil((p / 100) * v.length) - 1))
  return v[idx]
}

export interface SpeedStat {
  count: number
  p50: number | null
  p95: number | null
  max: number | null
  errors: number
}

export function speedStat(rows: { ms: number | null; ok?: boolean | null }[]): SpeedStat {
  const ms = rows.map(r => r.ms).filter((x): x is number => typeof x === 'number' && Number.isFinite(x))
  return {
    count: rows.length,
    p50: percentile(ms, 50),
    p95: percentile(ms, 95),
    max: ms.length ? Math.max(...ms) : null,
    errors: rows.filter(r => r.ok === false).length,
  }
}

/** Najwyższa wartość pola w liście pomiarów (szczyt z okresu). */
export function peak<T>(rows: T[], pick: (r: T) => number | null | undefined): number | null {
  let m: number | null = null
  for (const r of rows) {
    const v = pick(r)
    if (v != null && Number.isFinite(v) && (m == null || v > m)) m = v
  }
  return m
}

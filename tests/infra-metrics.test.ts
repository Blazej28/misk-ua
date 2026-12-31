import { describe, expect, it } from 'vitest'
import {
  computeSizeFromMemory,
  computeSizeFromSharedBuffers,
  cpuPct,
  hostMetrics,
  levelOf,
  nextComputeSize,
  parsePrometheus,
  percentile,
  projectWarnings,
  speedStat,
  type ProjectView,
} from '@/lib/infra/metrics-core'

/** Serwery i bazy (firma MiSK → „Serwery i bazy”): odczyt metryk Supabase, wielkość serwera, ostrzeżenia, percentyle. */

const GB = 1024 ** 3

const METRICS = `
# HELP node_memory_MemTotal_bytes Memory information field MemTotal_bytes.
# TYPE node_memory_MemTotal_bytes gauge
node_memory_MemTotal_bytes{service_type="db",supabase_project_ref="abc"} 1.0141e+09
node_memory_MemAvailable_bytes{service_type="db",supabase_project_ref="abc"} 2.0e+08
node_cpu_seconds_total{cpu="0",mode="idle",service_type="db"} 900
node_cpu_seconds_total{cpu="0",mode="user",service_type="db"} 80
node_cpu_seconds_total{cpu="0",mode="iowait",service_type="db"} 20
node_cpu_seconds_total{cpu="1",mode="idle",service_type="db"} 950
node_cpu_seconds_total{cpu="1",mode="system",service_type="db"} 50
node_load1{service_type="db"} 0.42
node_load5{service_type="db"} 0.3
node_load15{service_type="db"} 0.25
node_filesystem_size_bytes{device="/dev/root",fstype="ext4",mountpoint="/"} 1.0e+10
node_filesystem_avail_bytes{device="/dev/root",fstype="ext4",mountpoint="/"} 5.0e+09
node_filesystem_size_bytes{device="/dev/nvme1n1",fstype="ext4",mountpoint="/data"} 8.0e+09
node_filesystem_avail_bytes{device="/dev/nvme1n1",fstype="ext4",mountpoint="/data"} 2.0e+09
node_filesystem_size_bytes{device="tmpfs",fstype="tmpfs",mountpoint="/run"} 9.9e+10
pg_stat_database_num_backends{datname="postgres"} 12
pg_stat_database_num_backends{datname="template1"} 0
`

describe('metryki Supabase', () => {
  it('czyta format Prometheus z etykietami i liczbami w zapisie naukowym', () => {
    const s = parsePrometheus(METRICS)
    expect(s.find(x => x.name === 'node_memory_MemTotal_bytes')?.value).toBe(1.0141e9)
    expect(s.find(x => x.name === 'node_load1')?.labels.service_type).toBe('db')
    expect(s.some(x => x.name.startsWith('#'))).toBe(false)
  })

  it('pamięć, procesor, dysk z /data (nie tmpfs), połączenia', () => {
    const h = hostMetrics(parsePrometheus(METRICS))
    expect(h.mem_total_bytes).toBe(1.0141e9)
    expect(h.mem_avail_bytes).toBe(2e8)
    expect(h.cpu_count).toBe(2)
    expect(h.cpu_total_seconds).toBe(2000)
    expect(h.cpu_busy_seconds).toBe(130)
    expect(h.disk_total_bytes).toBe(8e9)
    expect(h.disk_avail_bytes).toBe(2e9)
    expect(h.load1).toBe(0.42)
    expect(h.connections).toBe(12)
  })

  it('zajętość procesora z różnicy dwóch pomiarów; restart serwera = brak wyniku', () => {
    const prev = { cpu_busy_seconds: 100, cpu_total_seconds: 1000 }
    expect(cpuPct(prev, { cpu_busy_seconds: 150, cpu_total_seconds: 1200 })).toBe(25)
    expect(cpuPct(null, { cpu_busy_seconds: 150, cpu_total_seconds: 1200 })).toBeNull()
    expect(cpuPct(prev, { cpu_busy_seconds: 10, cpu_total_seconds: 100 })).toBeNull()
  })
})

describe('wielkość serwera', () => {
  it('z pamięci (MemTotal trochę mniejsze od nominalnej)', () => {
    expect(computeSizeFromMemory(0.95 * GB)?.name).toBe('Micro')
    expect(computeSizeFromMemory(1.9 * GB)?.name).toBe('Small')
    expect(computeSizeFromMemory(7.7 * GB)?.name).toBe('Large')
    expect(computeSizeFromMemory(null)).toBeNull()
  })
  it('z shared_buffers (1/4 pamięci): 256 MB = Micro', () => {
    expect(computeSizeFromSharedBuffers(256 * 1024 * 1024)?.name).toBe('Micro')
  })
  it('następna wielkość', () => {
    expect(nextComputeSize('Micro')?.name).toBe('Small')
    expect(nextComputeSize('16XL')).toBeNull()
  })
})

describe('ostrzeżenia', () => {
  const base: ProjectView = {
    label: 'Baza wiedzy',
    compute: { name: 'Micro', ramGb: 1, cpu: '2 rdzenie współdzielone' },
    mem_used_pct: 40,
    mem_used_pct_max24: 50,
    cpu_pct: 10,
    cpu_pct_max24: 20,
    load1: 0.5,
    cpu_count: 2,
    disk_used_pct: 30,
    db_bytes: 3 * GB,
    disk_total_bytes: 8 * GB,
    connections: 10,
    max_connections: 60,
    largest_vector_index_bytes: 100 * 1024 * 1024,
    mem_total_bytes: GB,
  }
  it('w normie – brak ostrzeżeń', () => {
    expect(projectWarnings(base)).toEqual([])
  })
  it('indeks wektorowy prawie jak cała pamięć = alarm z podpowiedzią większego serwera', () => {
    const w = projectWarnings({ ...base, largest_vector_index_bytes: 975 * 1024 * 1024 })
    expect(w).toHaveLength(1)
    expect(w[0].level).toBe('alarm')
    expect(w[0].text).toContain('Small')
  })
  it('szczyt pamięci z 24 h liczy się, nawet gdy teraz jest mało', () => {
    const w = projectWarnings({ ...base, mem_used_pct: 30, mem_used_pct_max24: 95 })
    expect(w[0].level).toBe('alarm')
  })
  it('dysk i połączenia', () => {
    const w = projectWarnings({ ...base, disk_used_pct: 88, connections: 50 })
    expect(w.map(x => x.level)).toEqual(['alarm', 'uwaga'])
  })
  it('progi', () => {
    expect(levelOf(69)).toBe('ok')
    expect(levelOf(70)).toBe('uwaga')
    expect(levelOf(85)).toBe('alarm')
    expect(levelOf(null)).toBe('ok')
  })
})

describe('prędkość', () => {
  it('mediana i p95', () => {
    const v = Array.from({ length: 100 }, (_, i) => i + 1)
    expect(percentile(v, 50)).toBe(50)
    expect(percentile(v, 95)).toBe(95)
    expect(percentile([], 50)).toBeNull()
  })
  it('statystyka z błędami', () => {
    const s = speedStat([{ ms: 100 }, { ms: 300, ok: false }, { ms: 200 }])
    expect(s).toEqual({ count: 3, p50: 200, p95: 300, max: 300, errors: 1 })
  })
})

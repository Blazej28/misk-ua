'use client'

import { useCallback, useEffect, useState } from 'react'
import {
  AlertTriangle,
  CheckCircle2,
  Database,
  ExternalLink,
  Gauge,
  Loader2,
  RefreshCw,
  Server,
  Timer,
} from 'lucide-react'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { APP_LOCALE } from '@/lib/country'
import type { ProjectReport, SpeedReport } from '@/lib/infra/server'
import type { SpeedStat } from '@/lib/infra/metrics-core'

/**
 * Firma MiSK → „Serwery i bazy” (/misk/infrastruktura): wielkość serwerów Supabase, zajętość pamięci, procesora
 * i dysku, rozmiary baz, tabel i indeksów, szczyty z 24 h i 7 dni, ostrzeżenia „trzeba zwiększyć” i prędkość
 * MiSKi oraz kompendium. Dane: /api/nimda/infrastruktura (superadmin i Administratorzy MiSK).
 */

interface Report {
  measured_at: string
  projects: ProjectReport[]
  speed: SpeedReport | null
  total_db_bytes: number
  history_missing: boolean
}

const nf = (n: number, d = 0) => n.toLocaleString(APP_LOCALE, { maximumFractionDigits: d, minimumFractionDigits: d })
function bytes(b: number | null | undefined) {
  if (b == null) return '—'
  const u = ['B', 'KB', 'MB', 'GB', 'TB']
  let i = 0
  let v = Math.abs(b)
  while (v >= 1024 && i < u.length - 1) {
    v /= 1024
    i++
  }
  return `${b < 0 ? '−' : ''}${nf(v, v < 10 && i > 1 ? 2 : i > 1 ? 1 : 0)} ${u[i]}`
}
const pct = (v: number | null | undefined) => (v == null ? '—' : `${nf(v, v < 10 ? 1 : 0)}%`)
const ms = (v: number | null | undefined) => (v == null ? '—' : v >= 1000 ? `${nf(v / 1000, 1)} s` : `${nf(v)} ms`)

function barColor(v: number | null | undefined, warn = 70, alarm = 85) {
  if (v == null) return 'bg-muted-foreground/30'
  return v >= alarm ? 'bg-red-500' : v >= warn ? 'bg-amber-500' : 'bg-emerald-500'
}

function Meter({
  label,
  value,
  peak24,
  peak7,
  sub,
  warn,
  alarm,
}: {
  label: string
  value: number | null
  peak24?: number | null
  peak7?: number | null
  sub?: string
  warn?: number
  alarm?: number
}) {
  return (
    <div>
      <div className="mb-1 flex items-baseline justify-between gap-2 text-sm">
        <span className="font-medium">{label}</span>
        <span className="tabular-nums">{pct(value)}</span>
      </div>
      <div className="relative h-2.5 overflow-hidden rounded-full bg-muted">
        <div className={`h-full ${barColor(value, warn, alarm)}`} style={{ width: `${Math.min(100, value ?? 0)}%` }} />
        {peak24 != null && (
          <div
            className="absolute top-0 h-full w-0.5 bg-foreground/70"
            style={{ left: `${Math.min(99.5, peak24)}%` }}
            title="Szczyt z 24 h"
          />
        )}
      </div>
      <div className="mt-1 text-xs text-muted-foreground">
        {peak24 !== undefined && (
          <>
            szczyt 24 h: {pct(peak24)} · 7 dni: {pct(peak7)}
          </>
        )}
        {sub && <div>{sub}</div>}
      </div>
    </div>
  )
}

function Spark({ points, color }: { points: (number | null)[]; color: string }) {
  const v = points.map(p => (p == null ? null : Math.max(0, Math.min(100, p))))
  if (v.filter(x => x != null).length < 2)
    return (
      <div className="h-10 text-xs text-muted-foreground">
        Za mało pomiarów – wykres pojawi się po kilku pomiarach (co 15 minut).
      </div>
    )
  const w = 300
  const h = 40
  const step = w / (v.length - 1)
  const d = v
    .map((y, i) => (y == null ? null : `${i * step},${h - (y / 100) * h}`))
    .filter(Boolean)
    .join(' ')
  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="h-10 w-full" preserveAspectRatio="none" aria-hidden>
      <polyline points={d} fill="none" stroke={color} strokeWidth="1.5" vectorEffect="non-scaling-stroke" />
    </svg>
  )
}

function SpeedRow({ label, h24, d7, note }: { label: string; h24: SpeedStat; d7: SpeedStat; note?: string }) {
  return (
    <tr className="border-t border-border align-top">
      <td className="px-3 py-2">
        <div className="font-medium">{label}</div>
        {note && <div className="text-xs text-muted-foreground">{note}</div>}
      </td>
      <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">{ms(h24.p50)}</td>
      <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">{ms(h24.p95)}</td>
      <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">{nf(h24.count)}</td>
      <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">{ms(d7.p50)}</td>
      <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">{ms(d7.p95)}</td>
      <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">{ms(d7.max)}</td>
      <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">
        {nf(d7.count)}
        {d7.errors > 0 && <span className="ml-1 text-xs text-red-600">({d7.errors} błędów)</span>}
      </td>
    </tr>
  )
}

const PART_LABELS: Record<string, string> = { wektor_ms: 'wektor pytania', baza_ms: 'baza wiedzy', bez_wektora: '' }

function ProjectCard({ p }: { p: ProjectReport }) {
  const n = p.now
  const dash = p.ref ? `https://supabase.com/dashboard/project/${p.ref}` : null
  const connPct = n.connections != null && n.max_connections ? (100 * n.connections) / n.max_connections : null
  return (
    <Card className="border-border bg-card">
      <CardContent className="space-y-5 p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2 text-lg font-semibold">
              <Database className="h-5 w-5 text-muted-foreground" /> {p.label}
            </div>
            <div className="text-xs text-muted-foreground">
              Supabase {p.name} · Frankfurt (eu-central-1){n.ping_ms != null && <> · odpowiedź bazy {ms(n.ping_ms)}</>}
            </div>
          </div>
          <div className="text-right">
            <div className="flex items-center justify-end gap-2 font-semibold">
              <Server className="h-4 w-4 text-muted-foreground" />
              {p.compute
                ? `${p.compute.name} · ${nf(p.compute.ramGb, p.compute.ramGb < 1 ? 1 : 0)} GB RAM`
                : 'wielkość nieznana'}
            </div>
            <div className="text-xs text-muted-foreground">
              {p.compute?.cpu}
              {n.cpu_count ? ` (${n.cpu_count} widoczne)` : ''}
              {p.next_compute && (
                <>
                  {' '}
                  · następna: {p.next_compute.name} ({p.next_compute.ramGb} GB)
                </>
              )}
            </div>
          </div>
        </div>

        {p.warnings.length > 0 ? (
          <div className="space-y-1.5">
            {p.warnings.map((w, i) => (
              <div
                key={i}
                className={`flex gap-2 rounded-md border px-3 py-2 text-sm ${w.level === 'alarm' ? 'border-red-300 bg-red-50 text-red-900 dark:border-red-900 dark:bg-red-950/40 dark:text-red-200' : 'border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200'}`}
              >
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{w.text}</span>
              </div>
            ))}
          </div>
        ) : (
          <div className="flex items-center gap-2 text-sm text-emerald-700 dark:text-emerald-400">
            <CheckCircle2 className="h-4 w-4" /> Wszystko w normie – nic nie trzeba zwiększać.
          </div>
        )}

        <div className="grid gap-5 md:grid-cols-2">
          <Meter
            label="Pamięć RAM"
            value={p.mem_used_pct}
            peak24={p.peaks.h24.mem_used_pct}
            peak7={p.peaks.d7.mem_used_pct}
            warn={80}
            alarm={92}
            sub={
              n.mem_total_bytes != null
                ? `${bytes(n.mem_total_bytes - (n.mem_avail_bytes ?? 0))} z ${bytes(n.mem_total_bytes)}`
                : undefined
            }
          />
          <Meter
            label="Procesor (średnio z 15 min)"
            value={n.cpu_pct}
            peak24={p.peaks.h24.cpu_pct}
            peak7={p.peaks.d7.cpu_pct}
            sub={
              n.load1 != null
                ? `kolejka zadań (load): ${nf(n.load1, 2)} / ${nf(n.load5 ?? 0, 2)} / ${nf(n.load15 ?? 0, 2)} (1/5/15 min)`
                : undefined
            }
          />
          <Meter
            label="Dysk"
            value={p.disk_used_pct}
            sub={
              n.disk_total_bytes != null
                ? `${bytes(n.disk_total_bytes - (n.disk_avail_bytes ?? 0))} z ${bytes(n.disk_total_bytes)} (Supabase powiększa dysk sam przy 90%)`
                : undefined
            }
          />
          <Meter
            label="Połączenia z bazą"
            value={connPct}
            peak24={
              p.peaks.h24.connections != null && n.max_connections
                ? (100 * p.peaks.h24.connections) / n.max_connections
                : null
            }
            peak7={
              p.peaks.d7.connections != null && n.max_connections
                ? (100 * p.peaks.d7.connections) / n.max_connections
                : null
            }
            sub={
              n.connections != null
                ? `${n.connections} z ${n.max_connections ?? '?'}${p.stats ? ` · aktywne teraz: ${p.stats.active_connections}` : ''}`
                : undefined
            }
          />
        </div>

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {[
            ['Rozmiar bazy', bytes(n.db_bytes)],
            ['Przyrost w 7 dni', p.growth_7d_bytes == null ? '—' : bytes(p.growth_7d_bytes)],
            ['Trafienia w pamięć podręczną', pct(p.stats?.cache_hit_pct)],
            ['Postgres', p.stats ? `${p.stats.pg_version} · bufory ${bytes(p.stats.shared_buffers_bytes)}` : '—'],
          ].map(([l, v]) => (
            <div key={l} className="rounded-md border border-border px-3 py-2">
              <div className="text-xs text-muted-foreground">{l}</div>
              <div className="font-semibold tabular-nums">{v}</div>
            </div>
          ))}
        </div>

        <div className="grid gap-4 md:grid-cols-2">
          <div>
            <div className="mb-1 text-xs text-muted-foreground">Pamięć RAM, 7 dni (%)</div>
            <Spark points={p.history.map(h => h.mem)} color="#0ea5e9" />
          </div>
          <div>
            <div className="mb-1 text-xs text-muted-foreground">Procesor, 7 dni (%)</div>
            <Spark points={p.history.map(h => h.cpu)} color="#8b5cf6" />
          </div>
        </div>

        {p.stats && (
          <div className="grid gap-4 lg:grid-cols-2">
            <div className="overflow-x-auto rounded-lg border border-border">
              <table className="w-full text-sm">
                <thead className="text-left text-xs text-muted-foreground">
                  <tr>
                    <th className="px-3 py-2">Największe tabele</th>
                    <th className="px-3 py-2 text-right">Razem</th>
                    <th className="px-3 py-2 text-right">Indeksy</th>
                    <th className="px-3 py-2 text-right">Wiersze</th>
                  </tr>
                </thead>
                <tbody>
                  {p.stats.tables.slice(0, 10).map(t => (
                    <tr key={t.name} className="border-t border-border">
                      <td className="px-3 py-1.5 font-mono text-xs">{t.name.replace(/^public\./, '')}</td>
                      <td className="whitespace-nowrap px-3 py-1.5 text-right tabular-nums">{bytes(t.total_bytes)}</td>
                      <td className="whitespace-nowrap px-3 py-1.5 text-right tabular-nums">{bytes(t.index_bytes)}</td>
                      <td className="whitespace-nowrap px-3 py-1.5 text-right tabular-nums">{nf(t.rows)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="overflow-x-auto rounded-lg border border-border">
              <table className="w-full text-sm">
                <thead className="text-left text-xs text-muted-foreground">
                  <tr>
                    <th className="px-3 py-2">Największe indeksy</th>
                    <th className="px-3 py-2">Rodzaj</th>
                    <th className="px-3 py-2 text-right">Rozmiar</th>
                    <th className="px-3 py-2 text-right">% RAM</th>
                  </tr>
                </thead>
                <tbody>
                  {p.stats.indexes.slice(0, 10).map(i => (
                    <tr key={i.name} className="border-t border-border">
                      <td className="px-3 py-1.5 font-mono text-xs">{i.name.replace(/^public\./, '')}</td>
                      <td className="px-3 py-1.5 text-xs">
                        {i.method === 'hnsw' || i.method === 'ivfflat' ? `${i.method} (wektory)` : i.method}
                      </td>
                      <td className="whitespace-nowrap px-3 py-1.5 text-right tabular-nums">{bytes(i.bytes)}</td>
                      <td className="whitespace-nowrap px-3 py-1.5 text-right tabular-nums">
                        {n.mem_total_bytes
                          ? pct((100 * i.bytes) / n.mem_total_bytes)
                          : p.compute
                            ? pct((100 * i.bytes) / (p.compute.ramGb * 1024 ** 3))
                            : '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
          <span>
            {n.error ? <span className="text-amber-700 dark:text-amber-400">Niepełny pomiar: {n.error}. </span> : null}
            Pomiarów z 24 h: {p.samples_24h}
          </span>
          {dash && (
            <span className="flex gap-3">
              <a
                href={`${dash}/settings/compute-and-disk`}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 underline"
              >
                Zmień serwer i dysk <ExternalLink className="h-3 w-3" />
              </a>
              <a
                href={`${dash}/observability/database`}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 underline"
              >
                Wykresy Supabase <ExternalLink className="h-3 w-3" />
              </a>
            </span>
          )}
        </div>
      </CardContent>
    </Card>
  )
}

export default function MiskInfrastructurePage() {
  const [data, setData] = useState<Report | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const r = await fetch('/api/nimda/infrastruktura', { cache: 'no-store' })
      const d = await r.json()
      if (!r.ok) throw new Error(d.error || 'Błąd')
      setData(d)
      setError(null)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    load()
  }, [load])

  const warnings = data?.projects.flatMap(p => p.warnings) ?? []
  const s = data?.speed

  return (
    <div className="mx-auto max-w-6xl space-y-6 p-4 text-foreground md:p-8">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold">
            <Gauge className="h-6 w-6" /> Serwery i bazy
          </h1>
          <p className="text-sm text-muted-foreground">
            Wielkość serwerów, pamięć, procesor, dysk i rozmiary baz MiSK PL. Zielone – w normie, żółte – uwaga,
            czerwone – trzeba zwiększyć. Szczyty liczone z pomiarów co 15 minut.
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={load} disabled={loading} className="border-border bg-card">
          <RefreshCw className={`mr-2 h-4 w-4 ${loading ? 'animate-spin' : ''}`} /> Zmierz teraz
        </Button>
      </div>

      {loading && !data ? (
        <div className="flex justify-center py-10">
          <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
        </div>
      ) : error ? (
        <p className="py-8 text-center text-sm text-muted-foreground">{error}</p>
      ) : data ? (
        <>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            {[
              ['Bazy', String(data.projects.length)],
              ['Wszystkie bazy razem', bytes(data.total_db_bytes)],
              ['Ostrzeżenia', String(warnings.length)],
              [
                'Pomiar',
                new Date(data.measured_at).toLocaleTimeString(APP_LOCALE, { hour: '2-digit', minute: '2-digit' }),
              ],
            ].map(([l, v]) => (
              <Card key={l} className="border-border bg-card">
                <CardContent className="p-4">
                  <div
                    className={`text-xl font-bold ${l === 'Ostrzeżenia' && warnings.length ? 'text-amber-700 dark:text-amber-400' : ''}`}
                  >
                    {v}
                  </div>
                  <div className="text-xs text-muted-foreground">{l}</div>
                </CardContent>
              </Card>
            ))}
          </div>

          {data.history_missing && (
            <p className="text-sm text-amber-700 dark:text-amber-400">
              Brak tabeli pomiarów (migracja 430 jeszcze nie weszła) – widać tylko stan na teraz, bez szczytów.
            </p>
          )}

          {data.projects.map(p => (
            <ProjectCard key={p.key} p={p} />
          ))}

          <Card className="border-border bg-card">
            <CardContent className="space-y-3 p-5">
              <div className="flex items-center gap-2 text-lg font-semibold">
                <Timer className="h-5 w-5 text-muted-foreground" /> Prędkość
              </div>
              <p className="text-xs text-muted-foreground">
                Mediana (połowa odpowiedzi szybciej) i p95 (95 na 100 odpowiedzi szybciej). Czas MiSKi liczony od
                pytania do gotowej odpowiedzi.
              </p>
              {!s ? (
                <p className="text-sm text-muted-foreground">Pomiary prędkości chwilowo niedostępne.</p>
              ) : (
                <div className="overflow-x-auto rounded-lg border border-border">
                  <table className="w-full min-w-[760px] text-sm">
                    <thead className="text-left text-xs text-muted-foreground">
                      <tr>
                        <th className="px-3 py-2">Co mierzymy</th>
                        <th className="px-3 py-2 text-right">Mediana 24 h</th>
                        <th className="px-3 py-2 text-right">p95 24 h</th>
                        <th className="px-3 py-2 text-right">Ile 24 h</th>
                        <th className="px-3 py-2 text-right">Mediana 7 dni</th>
                        <th className="px-3 py-2 text-right">p95 7 dni</th>
                        <th className="px-3 py-2 text-right">Najdłużej</th>
                        <th className="px-3 py-2 text-right">Ile 7 dni</th>
                      </tr>
                    </thead>
                    <tbody>
                      <SpeedRow label="MiSKa – czat w aplikacji" {...s.miska.app} />
                      <SpeedRow label="MiSKa – WhatsApp" {...s.miska.whatsapp} />
                      <SpeedRow
                        label="MiSKa – odpowiedzi modelu AI"
                        note="tylko pytania, na które odpowiadał model (bez reguł i akcji)"
                        {...s.miska.ai}
                      />
                      {s.kinds.map(k => (
                        <SpeedRow
                          key={k.kind}
                          label={k.label}
                          h24={k.h24}
                          d7={k.d7}
                          note={
                            k.parts
                              ? Object.entries(k.parts)
                                  .filter(([key]) => PART_LABELS[key] !== '')
                                  .map(
                                    ([key, v]) => `${PART_LABELS[key] ?? key}: mediana ${ms(v.p50)}, p95 ${ms(v.p95)}`,
                                  )
                                  .join(' · ')
                              : undefined
                          }
                        />
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </CardContent>
          </Card>
        </>
      ) : null}
    </div>
  )
}

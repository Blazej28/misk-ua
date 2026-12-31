'use client'

import { useCallback, useEffect, useState } from 'react'
import { ArrowRight, Download, Loader2, Route } from 'lucide-react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { ActionsList, formatDuration, type ActionItem } from './coverage'
import { noFormula } from '@/lib/security/csv-safe'

interface MoveItem {
  from: string
  from_label: string
  to: string
  to_label: string
  moves: number
  users: number
}
interface SegPanel {
  path: string
  label: string
  visits: number
  seconds: number
  users: number
  tabs: { tab: string; visits: number; seconds: number }[]
}
interface Segment {
  key: string
  users: number
  companies: number
  visits: number
  seconds: number
  moves_total: number
  share: number
  via: Record<string, number>
  device: Record<string, number>
  panels: SegPanel[]
  actions: ActionItem[]
  moves: MoveItem[]
  starts: { path: string; label: string; moves: number }[]
}
interface GroupsData {
  dim: string
  dims: { id: string; label: string }[]
  nav_ready: boolean
  segments: Segment[]
  scope: Segment
}

const VIA: { id: string; label: string; color: string }[] = [
  { id: 'menu', label: 'menu', color: 'bg-amber-500' },
  { id: 'strona', label: 'przycisk na stronie', color: 'bg-cyan-500' },
  { id: 'naglowek', label: 'nagłówek / skróty', color: 'bg-violet-500' },
  { id: 'wstecz', label: 'wstecz', color: 'bg-zinc-400' },
  { id: 'inne', label: 'inaczej', color: 'bg-zinc-600' },
]

/** Pasek: którędy ludzie przechodzą między panelami (menu vs przyciski na stronie…). */
function ViaBar({ via, device }: { via: Record<string, number>; device: Record<string, number> }) {
  const total = Object.values(via).reduce((s, x) => s + x, 0)
  if (!total) return <p className="text-xs text-zinc-400">Brak zapisanych przejść.</p>
  const phone = device.telefon ?? 0
  const pct = (n: number) => `${Math.round((n / total) * 100)}%`
  return (
    <div>
      <div className="flex h-2 overflow-hidden rounded-full bg-zinc-800">
        {VIA.map(v =>
          via[v.id] ? (
            <div key={v.id} className={v.color} style={{ width: `${(via[v.id] / total) * 100}%` }} title={v.label} />
          ) : null,
        )}
      </div>
      <div className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-[11px] text-zinc-400">
        {VIA.filter(v => via[v.id]).map(v => (
          <span key={v.id} className="inline-flex items-center gap-1">
            <span className={`inline-block h-2 w-2 rounded-full ${v.color}`} />
            {v.label} {pct(via[v.id])}
          </span>
        ))}
        <span>· na telefonie {pct(phone)}</span>
      </div>
    </div>
  )
}

function MovesList({ moves }: { moves: MoveItem[] }) {
  if (!moves.length) return <p className="py-2 text-xs text-zinc-400">Brak przejść w tym okresie.</p>
  const max = Math.max(1, ...moves.map(m => m.moves))
  return (
    <div className="space-y-1.5">
      {moves.map(m => (
        <div key={`${m.from}|${m.to}`} className="text-sm">
          <div className="flex items-baseline justify-between gap-3">
            <span className="flex min-w-0 items-center gap-1 truncate">
              <span className="truncate text-zinc-300">{m.from_label}</span>
              <ArrowRight className="h-3 w-3 shrink-0 text-zinc-400" />
              <span className="truncate font-medium">{m.to_label}</span>
            </span>
            <span className="shrink-0 text-xs text-zinc-400">
              <span className="font-semibold text-zinc-100">{m.moves}</span> × · {m.users} os.
            </span>
          </div>
          <div className="mt-0.5 h-1 overflow-hidden rounded-full bg-zinc-800">
            <div
              className="h-full rounded-full bg-emerald-500"
              style={{ width: `${Math.max(2, (m.moves / max) * 100)}%` }}
            />
          </div>
        </div>
      ))}
    </div>
  )
}

function PanelsShort({ panels }: { panels: SegPanel[] }) {
  if (!panels.length) return <p className="py-2 text-xs text-zinc-400">Brak wejść.</p>
  const max = Math.max(1, ...panels.map(p => p.seconds))
  return (
    <div className="space-y-1.5">
      {panels.map((p, i) => (
        <div key={p.path} className="text-sm">
          <div className="flex items-baseline justify-between gap-3">
            <span className="min-w-0 truncate">
              <span className="mr-1 text-xs text-zinc-400">{i + 1}.</span>
              {p.label}
            </span>
            <span className="shrink-0 text-xs text-zinc-400">
              <span className="font-semibold text-zinc-100">{formatDuration(p.seconds)}</span> · {p.visits} wejść ·{' '}
              {p.users} os.
            </span>
          </div>
          {p.tabs.length > 0 && (
            <div className="truncate pl-5 text-[11px] text-zinc-400">
              zakładki: {p.tabs.map(t => `${t.tab} (${t.visits})`).join(', ')}
            </div>
          )}
          <div className="mt-0.5 h-1 overflow-hidden rounded-full bg-zinc-800">
            <div
              className="h-full rounded-full bg-amber-500"
              style={{ width: `${Math.max(2, (p.seconds / max) * 100)}%` }}
            />
          </div>
        </div>
      ))}
    </div>
  )
}

const csvCell = (v: string | number) => {
  const s = noFormula(String(v))
  return /[";\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

function downloadCsv(data: GroupsData, days: number) {
  const lines = [
    ['Grupa', 'Rodzaj', 'Panel / skąd', 'Zakładka / przycisk / dokąd', 'Liczba', 'Czas (s)', 'Osoby'].join(';'),
  ]
  for (const s of data.segments) {
    for (const p of s.panels) {
      lines.push([s.key, 'panel', p.label, '', p.visits, p.seconds, p.users].map(csvCell).join(';'))
      for (const t of p.tabs)
        lines.push([s.key, 'zakładka', p.label, t.tab, t.visits, t.seconds, ''].map(csvCell).join(';'))
    }
    for (const a of s.actions)
      lines.push([s.key, 'kliknięcie', a.label, a.action, a.clicks, '', a.users].map(csvCell).join(';'))
    for (const m of s.moves)
      lines.push([s.key, 'przejście', m.from_label, m.to_label, m.moves, '', m.users].map(csvCell).join(';'))
    for (const [via, n] of Object.entries(s.via))
      lines.push([s.key, 'którędy', via, '', n, '', ''].map(csvCell).join(';'))
  }
  const blob = new Blob(['﻿' + lines.join('\n')], { type: 'text/csv;charset=utf-8' })
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = `aktywnosc-grupy-${data.dim}-${days}dni.csv`
  a.click()
  URL.revokeObjectURL(a.href)
}

/**
 * „Grupy i ścieżki”: porównanie, jak korzystają z programu właściciele, księgowe (przy JDG, spółkach,
 * KPiR, ryczałcie, pełnej księgowości) i administracja – na czym spędzają czas, w co klikają, jak przechodzą
 * między panelami. Na tej podstawie planujemy układ menu i pulpitu.
 */
export function GroupsSection({
  days,
  company,
  user,
  scopeLabel,
}: {
  days: number
  company: string
  user: string
  scopeLabel: string
}) {
  const [dim, setDim] = useState('rola')
  const [data, setData] = useState<GroupsData | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [openSeg, setOpenSeg] = useState<string | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const p = new URLSearchParams({ days: String(days), dim })
      if (company) p.set('company', company)
      if (user) p.set('user', user)
      const r = await fetch(`/api/nimda/aktywnosc/grupy?${p}`, { cache: 'no-store' })
      const d = await r.json()
      if (!r.ok) throw new Error(d.error || 'Błąd')
      setData(d)
      setError(null)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setLoading(false)
    }
  }, [days, dim, company, user])

  useEffect(() => {
    load()
  }, [load])

  const filtered = !!(company || user)

  return (
    <>
      <Card className="border-zinc-800 bg-zinc-900">
        <CardHeader className="pb-2">
          <div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-start">
            <div>
              <CardTitle className="flex items-center gap-2 text-base text-zinc-100">
                <Route className="h-4 w-4 text-emerald-400" /> Grupy użytkowników
              </CardTitle>
              <p className="text-xs text-zinc-400">
                Jak korzystają z programu różne grupy: właściciele, księgowe, administracja firm – osobno przy JDG i
                spółkach, przy KPiR, ryczałcie i pełnej księgowości. Rola to rola osoby w danej firmie. Kliknij grupę,
                żeby zobaczyć jej panele, kliknięcia i ścieżki.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 sm:shrink-0">
              <select
                value={dim}
                onChange={e => setDim(e.target.value)}
                className="h-9 max-w-[18rem] rounded-md border border-zinc-700 bg-zinc-900 px-2 text-sm"
                aria-label="Podział na grupy"
              >
                {(data?.dims ?? [{ id: 'rola', label: 'Rola' }]).map(d => (
                  <option key={d.id} value={d.id}>
                    {d.label}
                  </option>
                ))}
              </select>
              <Button
                variant="outline"
                size="sm"
                className="border-zinc-700 bg-zinc-900"
                disabled={!data?.segments.length}
                onClick={() => data && downloadCsv(data, days)}
              >
                <Download className="mr-2 h-4 w-4" /> CSV
              </Button>
            </div>
          </div>
        </CardHeader>
        <CardContent className="space-y-2 p-3 sm:p-4">
          {loading && !data ? (
            <div className="flex justify-center py-6">
              <Loader2 className="h-5 w-5 animate-spin text-zinc-400" />
            </div>
          ) : error ? (
            <p className="py-4 text-center text-sm text-zinc-400">{error}</p>
          ) : data ? (
            <>
              {!data.nav_ready && (
                <p className="rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
                  Zapis przejść między panelami ruszy po migracji 338. Czas i kliknięcia grup są już liczone z
                  wcześniejszych danych.
                </p>
              )}
              {data.segments.length === 0 && (
                <p className="py-4 text-center text-sm text-zinc-400">Brak danych w tym okresie.</p>
              )}
              {data.segments.map(s => {
                const isOpen = openSeg === s.key
                return (
                  <div key={s.key} className="rounded-md border border-zinc-800">
                    <button
                      type="button"
                      className="flex w-full flex-col gap-1 px-3 py-2 text-left hover:bg-zinc-800/40"
                      onClick={() => setOpenSeg(isOpen ? null : s.key)}
                      aria-expanded={isOpen}
                    >
                      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                        <span className="font-medium">{s.key}</span>
                        <span className="text-xs text-zinc-400">
                          {s.users} os. · {s.companies} firm ·{' '}
                          <span className="font-semibold text-zinc-100">{formatDuration(s.seconds)}</span> · {s.visits}{' '}
                          wejść · {s.moves_total} przejść
                        </span>
                      </div>
                      <div className="truncate text-xs text-zinc-400">
                        Najdłużej:{' '}
                        {s.panels
                          .slice(0, 4)
                          .map(p => p.label)
                          .join(', ') || '–'}
                      </div>
                      <ViaBar via={s.via} device={s.device} />
                    </button>
                    {isOpen && (
                      <div className="grid gap-4 border-t border-zinc-800 p-3 lg:grid-cols-3">
                        <div className="min-w-0">
                          <div className="mb-2 text-xs font-semibold text-zinc-400">Na co spędza najwięcej czasu</div>
                          <PanelsShort panels={s.panels} />
                        </div>
                        <div className="min-w-0">
                          <div className="mb-2 text-xs font-semibold text-zinc-400">W co klika najczęściej</div>
                          <ActionsList actions={s.actions} />
                        </div>
                        <div className="min-w-0 space-y-3">
                          <div>
                            <div className="mb-2 text-xs font-semibold text-zinc-400">Najczęstsze przejścia</div>
                            <MovesList moves={s.moves} />
                          </div>
                          {s.starts.length > 0 && (
                            <div>
                              <div className="mb-1 text-xs font-semibold text-zinc-400">
                                Dokąd idzie zaraz po wejściu
                              </div>
                              <div className="text-xs text-zinc-300">
                                {s.starts.map(x => `${x.label} (${x.moves})`).join(', ')}
                              </div>
                            </div>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                )
              })}
            </>
          ) : null}
        </CardContent>
      </Card>

      {data && (
        <Card className="border-zinc-800 bg-zinc-900">
          <CardHeader className="pb-2">
            <CardTitle className="text-base text-zinc-100">
              Ścieżki: skąd → dokąd{filtered ? ` · ${scopeLabel}` : ''}
            </CardTitle>
            <p className="text-xs text-zinc-400">
              Najczęstsze przejścia między panelami i którędy (menu, przycisk na stronie, nagłówek, wstecz). Częste
              przejście przez menu między tymi samymi panelami podpowiada, że warto dać skrót prosto na stronie.
              {filtered ? '' : ' Wybierz firmę albo osobę u góry, żeby zobaczyć jej ścieżki.'}
            </p>
          </CardHeader>
          <CardContent className="space-y-3 p-3 sm:p-4">
            <ViaBar via={data.scope.via} device={data.scope.device} />
            <MovesList moves={data.scope.moves} />
            {data.scope.starts.length > 0 && (
              <p className="text-xs text-zinc-400">
                Zaraz po wejściu do programu: {data.scope.starts.map(x => `${x.label} (${x.moves})`).join(', ')}
              </p>
            )}
          </CardContent>
        </Card>
      )}
    </>
  )
}

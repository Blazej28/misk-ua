'use client'

import { APP_LOCALE } from '@/lib/country'
import { useCallback, useEffect, useRef, useState } from 'react'
import { AlertTriangle, CheckCircle2, ChevronDown, Download, Loader2, RefreshCw, RotateCcw, Square } from 'lucide-react'
import { toast } from 'sonner'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Progress } from '@/components/ui/progress'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { cn } from '@/lib/utils'

interface CompanyRow {
  company_id: string
  name: string
  total: number
  with_xml: number
  errors: number
  gave_up: number
}

interface CompanyProgress {
  downloaded: number
  failed: number
  limited?: boolean
  error?: string | null
  note?: string | null
  retry_at?: string | null
}

type RunStatus = 'running' | 'stopping' | 'done' | 'stopped' | 'limited' | 'error'

interface Run {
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

interface ErrorGroup {
  reason: string
  count: number
  company_ids: string[]
  examples: string[]
  last_at: string | null
}

interface State {
  companies: CompanyRow[]
  run: Run | null
  running: boolean
  runs: Run[]
  errors: ErrorGroup[]
  max_attempts: number
  last_download: string | null
}

const FAST_MS = 3_000
const SLOW_MS = 30_000

const STATUS: Record<RunStatus, { label: string; cls: string }> = {
  running: { label: 'Trwa pobieranie', cls: 'bg-blue-500/15 text-blue-300 border-blue-500/30' },
  stopping: { label: 'Zatrzymywanie…', cls: 'bg-amber-500/15 text-amber-300 border-amber-500/30' },
  done: { label: 'Zakończone', cls: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30' },
  stopped: { label: 'Zatrzymane', cls: 'bg-zinc-500/15 text-zinc-300 border-zinc-500/30' },
  limited: { label: 'Limit KSeF', cls: 'bg-amber-500/15 text-amber-300 border-amber-500/30' },
  error: { label: 'Błąd', cls: 'bg-red-500/15 text-red-300 border-red-500/30' },
}

const TRIGGER: Record<string, string> = {
  manual: 'ręcznie',
  cron: 'nocny',
  retry: 'ponowienie błędów',
  miska: 'z MiSKi',
}

const fmtTime = (iso: string | null) =>
  iso ? new Date(iso).toLocaleTimeString(APP_LOCALE, { hour: '2-digit', minute: '2-digit' }) : '–'
const fmtDateTime = (iso: string | null) =>
  iso
    ? new Date(iso).toLocaleString(APP_LOCALE, { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })
    : '–'

function fmtDuration(ms: number) {
  if (!Number.isFinite(ms) || ms <= 0) return '–'
  const min = Math.round(ms / 60_000)
  if (min < 1) return '< 1 min'
  if (min < 60) return `${min} min`
  return `${Math.floor(min / 60)} h ${min % 60} min`
}

const pct = (a: number, b: number) => (b > 0 ? Math.min(100, (a / b) * 100) : 0)

function StatusBadge({ status }: { status: RunStatus }) {
  const s = STATUS[status] ?? STATUS.error
  return (
    <span
      className={cn('inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium', s.cls)}
    >
      {(status === 'running' || status === 'stopping') && <Loader2 className="h-3 w-3 animate-spin" />}
      {status === 'done' && <CheckCircle2 className="h-3 w-3" />}
      {(status === 'error' || status === 'limited') && <AlertTriangle className="h-3 w-3" />}
      {s.label}
    </span>
  )
}

/** Panel superadmina: pobieranie treści (pozycji) faktur zakupowych z KSeF z postępem na żywo. */
export function KsefXmlPanel() {
  const [state, setState] = useState<State | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [now, setNow] = useState(() => Date.now())
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)

  const load = useCallback(async () => {
    try {
      const res = await fetch('/api/nimda/ksef-xml', { cache: 'no-store' })
      const json = await res.json()
      if (!res.ok || !json.success) throw new Error(json.error || 'Błąd')
      setState(json)
      setNow(Date.now())
      return json as State
    } catch {
      return null
    }
  }, [])

  // Odpytywanie: co 3 s w trakcie pobierania, co 30 s gdy nic się nie dzieje; wstrzymane, gdy karta jest w tle
  const running = !!state?.running
  useEffect(() => {
    let cancelled = false
    const tick = async () => {
      if (!document.hidden) await load()
      if (!cancelled) timer.current = setTimeout(tick, running ? FAST_MS : SLOW_MS)
    }
    timer.current = setTimeout(tick, state ? (running ? FAST_MS : SLOW_MS) : 0)
    const onVisible = () => {
      if (!document.hidden) load()
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      cancelled = true
      if (timer.current) clearTimeout(timer.current)
      document.removeEventListener('visibilitychange', onVisible)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [running, load])

  // Zegar dla czasu trwania i szacunku (co sekundę, tylko w trakcie pobierania)
  useEffect(() => {
    if (!running) return
    const t = setInterval(() => setNow(Date.now()), 1_000)
    return () => clearInterval(t)
  }, [running])

  async function act(action: 'start' | 'retry' | 'stop', companyId?: string) {
    setBusy(action + (companyId ?? ''))
    try {
      const res = await fetch('/api/nimda/ksef-xml', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ action, company_id: companyId }),
      })
      const json = await res.json()
      if (!res.ok || !json.success) throw new Error(json.error || 'Nie udało się')
      setState(json)
      toast.success(json.message ?? 'OK')
      // Pierwsza partia rusza w tle po odpowiedzi: odśwież zaraz, żeby złapać stan „trwa”
      setTimeout(load, 1_500)
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Błąd')
    } finally {
      setBusy(null)
    }
  }

  const rows = state?.companies ?? []
  const run = state?.run ?? null
  const total = rows.reduce((n, r) => n + r.total, 0)
  const done = rows.reduce((n, r) => n + r.with_xml, 0)
  const gaveUp = rows.reduce((n, r) => n + r.gave_up, 0)
  const errorsTotal = rows.reduce((n, r) => n + r.errors, 0)
  const toDo = Math.max(0, total - done - gaveUp)

  // Tempo i szacowany czas z bieżącego przebiegu
  const elapsed = run ? (running ? now : Date.parse(run.finished_at ?? run.updated_at)) - Date.parse(run.started_at) : 0
  const ratePerMin = run && elapsed > 20_000 ? run.downloaded / (elapsed / 60_000) : 0
  const eta = running && ratePerMin > 0 ? (toDo / ratePerMin) * 60_000 : NaN
  const runPct = run ? pct(run.downloaded + run.failed, run.total_at_start) : 0

  return (
    <Card>
      <CardHeader className="flex flex-col gap-4 space-y-0 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <CardTitle className="text-base">Treść faktur zakupowych z KSeF</CardTitle>
            {run && <StatusBadge status={run.status} />}
          </div>
          <CardDescription>
            Pozycje faktur (potrzebne np. MiSCe do „policz pozycje ze słowem rigips”). Pobierane co noc; tu możesz
            uruchomić od razu.
            {state?.last_download && ` Ostatnio pobrana faktura: ${fmtDateTime(state.last_download)}.`}
          </CardDescription>
        </div>
        <div className="flex shrink-0 flex-wrap gap-2">
          <Button variant="outline" size="icon" onClick={() => load()} aria-label="Odśwież">
            <RefreshCw className="h-4 w-4" />
          </Button>
          {errorsTotal > 0 && (
            <Button variant="outline" onClick={() => act('retry')} disabled={!!busy}>
              {busy === 'retry' ? (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              ) : (
                <RotateCcw className="mr-2 h-4 w-4" />
              )}
              Ponów błędy ({errorsTotal})
            </Button>
          )}
          {running ? (
            <Button variant="outline" onClick={() => act('stop')} disabled={!!busy || run?.status === 'stopping'}>
              {busy === 'stop' ? (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              ) : (
                <Square className="mr-2 h-4 w-4" />
              )}
              Zatrzymaj
            </Button>
          ) : (
            <Button onClick={() => act('start')} disabled={!!busy || toDo === 0}>
              {busy === 'start' ? (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              ) : (
                <Download className="mr-2 h-4 w-4" />
              )}
              Pobierz treść faktur z KSeF
            </Button>
          )}
        </div>
      </CardHeader>

      {state && (
        <CardContent className="space-y-5 text-sm">
          {/* Postęp ogólny */}
          <div className="space-y-2">
            <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
              <span className="font-medium">
                Pobrano {done.toLocaleString(APP_LOCALE)} z {total.toLocaleString(APP_LOCALE)} (
                {pct(done, total).toFixed(1)}
                %)
              </span>
              <span className="text-muted-foreground tabular-nums">
                zostało {toDo.toLocaleString(APP_LOCALE)}
                {gaveUp > 0 && ` · ${gaveUp} wstrzymanych po ${state.max_attempts} próbach`}
              </span>
            </div>
            <Progress value={pct(done, total)} className="h-3" />
          </div>

          {/* Bieżący / ostatni przebieg */}
          {run && (
            <div className="rounded-lg border border-border/60 bg-muted/20 p-3 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-medium">
                  {running ? 'Bieżący przebieg' : 'Ostatni przebieg'}{' '}
                  <span className="font-normal text-muted-foreground">
                    ({TRIGGER[run.trigger] ?? run.trigger}, start {fmtDateTime(run.started_at)}, partia {run.hop + 1})
                  </span>
                </span>
                <span className="tabular-nums text-muted-foreground">
                  {run.downloaded} / {run.total_at_start}
                  {run.failed > 0 && <span className="text-red-400"> · {run.failed} błędów</span>}
                </span>
              </div>
              <Progress value={runPct} className="h-2" />
              <div className="flex flex-wrap gap-x-5 gap-y-1 text-xs text-muted-foreground">
                <span>Czas: {fmtDuration(elapsed)}</span>
                {ratePerMin > 0 && <span>Tempo: {ratePerMin.toFixed(1)} faktur/min</span>}
                {running && (
                  <span>
                    Szacowany koniec:{' '}
                    {Number.isFinite(eta)
                      ? `za ~${fmtDuration(eta)} (ok. ${fmtTime(new Date(now + eta).toISOString())})`
                      : 'liczę…'}
                  </span>
                )}
                {!running && run.finished_at && <span>Koniec: {fmtDateTime(run.finished_at)}</span>}
                {run.message && <span className="text-foreground/80">{run.message}</span>}
              </div>
            </div>
          )}

          {/* Firmy */}
          {rows.length > 0 && (
            <div className="space-y-3">
              {rows.map(r => {
                const p = run?.companies?.[r.company_id]
                const active = running && run?.current_company_id === r.company_id
                const left = Math.max(0, r.total - r.with_xml - r.gave_up)
                const compRate = p && elapsed > 20_000 ? p.downloaded / (elapsed / 60_000) : 0
                return (
                  <div key={r.company_id} className="space-y-1">
                    <div className="flex items-center justify-between gap-4">
                      <span className={cn('truncate', active && 'text-blue-300')}>
                        {active && <Loader2 className="mr-1.5 inline h-3 w-3 animate-spin" />}
                        {r.name}
                      </span>
                      <span className="shrink-0 tabular-nums text-muted-foreground">
                        {r.with_xml} / {r.total}
                      </span>
                    </div>
                    <Progress
                      value={pct(r.with_xml, r.total)}
                      className={cn(
                        'h-1.5',
                        r.with_xml >= r.total && r.total > 0 && '[&>[data-slot=progress-indicator]]:bg-emerald-500',
                      )}
                    />
                    <div className="flex flex-wrap gap-x-4 text-xs text-muted-foreground">
                      {left === 0 && r.total > 0 && r.errors === 0 && <span className="text-emerald-400">Komplet</span>}
                      {left > 0 && <span>zostało {left}</span>}
                      {p && p.downloaded > 0 && <span>w tym przebiegu +{p.downloaded}</span>}
                      {running && compRate > 0 && left > 0 && <span>~{fmtDuration((left / compRate) * 60_000)}</span>}
                      {p?.note && (running || !p.limited) && (
                        <span className={cn(active ? 'text-blue-300' : 'text-foreground/70')}>{p.note}</span>
                      )}
                      {p?.limited && !running && (
                        <span className="text-amber-400">
                          limit zapytań KSeF
                          {p.retry_at && Date.parse(p.retry_at) > now
                            ? ` – można ponowić po ${fmtTime(p.retry_at)}`
                            : ''}
                        </span>
                      )}
                      {p?.error && <span className="text-red-400">brak połączenia z KSeF: {p.error}</span>}
                      {r.errors > 0 && (
                        <span className="text-red-400">
                          {r.errors} z błędem{r.gave_up > 0 && ` (${r.gave_up} wstrzymanych)`}{' '}
                          <button
                            type="button"
                            className="underline underline-offset-2 hover:text-red-300 disabled:opacity-50"
                            disabled={!!busy}
                            onClick={() => act('retry', r.company_id)}
                          >
                            ponów
                          </button>
                        </span>
                      )}
                    </div>
                  </div>
                )
              })}
            </div>
          )}

          {/* Błędy wg powodu */}
          {state.errors.length > 0 && (
            <Collapsible>
              <CollapsibleTrigger className="group flex w-full items-center gap-2 text-left text-sm font-medium text-red-300">
                <AlertTriangle className="h-4 w-4" />
                Błędy pobierania ({errorsTotal}) – powody
                <ChevronDown className="ml-auto h-4 w-4 transition-transform group-data-[state=open]:rotate-180" />
              </CollapsibleTrigger>
              <CollapsibleContent className="mt-2 space-y-2">
                {state.errors.map(g => (
                  <div key={g.reason} className="rounded-md border border-red-500/20 bg-red-500/5 p-2 text-xs">
                    <div className="flex justify-between gap-3">
                      <span className="break-words text-foreground/90">{g.reason}</span>
                      <span className="shrink-0 tabular-nums text-red-300">{g.count}×</span>
                    </div>
                    <div className="mt-1 text-muted-foreground">
                      {g.company_ids.map(id => rows.find(r => r.company_id === id)?.name ?? id).join(', ')}
                      {g.examples.length > 0 && ` · np. ${g.examples.join(', ')}`}
                      {g.last_at && ` · ostatnio ${fmtDateTime(g.last_at)}`}
                    </div>
                  </div>
                ))}
              </CollapsibleContent>
            </Collapsible>
          )}

          {/* Historia */}
          {state.runs.length > 1 && (
            <Collapsible>
              <CollapsibleTrigger className="group flex w-full items-center gap-2 text-left text-sm font-medium text-muted-foreground">
                Poprzednie przebiegi
                <ChevronDown className="ml-auto h-4 w-4 transition-transform group-data-[state=open]:rotate-180" />
              </CollapsibleTrigger>
              <CollapsibleContent className="mt-2 space-y-1 text-xs">
                {state.runs.slice(1).map(r => (
                  <div
                    key={r.id}
                    className="flex flex-wrap items-center justify-between gap-2 border-b border-border/40 py-1 last:border-0"
                  >
                    <span className="flex items-center gap-2">
                      <StatusBadge status={r.status} />
                      {fmtDateTime(r.started_at)} · {TRIGGER[r.trigger] ?? r.trigger}
                    </span>
                    <span className="tabular-nums text-muted-foreground">
                      +{r.downloaded}
                      {r.failed > 0 && `, ${r.failed} błędów`} ·{' '}
                      {fmtDuration(Date.parse(r.finished_at ?? r.updated_at) - Date.parse(r.started_at))}
                    </span>
                  </div>
                ))}
              </CollapsibleContent>
            </Collapsible>
          )}
        </CardContent>
      )}
    </Card>
  )
}

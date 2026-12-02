'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { Download, Loader2, Pause, Pencil, Play, Plus, Sparkles, Timer, Trash2, TriangleAlert } from 'lucide-react'
import { toast } from 'sonner'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { SearchableSelect } from '@/components/ui/searchable-select'
import { api } from '@/components/invoicing/api'
import { InfoTip } from '@/components/personal/info-tip'
import { useApp } from '@/lib/context'
import { currentMonth, monthLabelLower, recentMonths } from '@/lib/months'
import { WARN_FACTOR, formatMinutes, warsawDate, type PricingStatus } from '@/lib/office/time-core'

interface Company {
  id: string
  name: string
  nip: string | null
}
interface Entry {
  id: string
  company_id: string
  work_date: string
  started_at: string | null
  ended_at: string | null
  minutes: number
  note: string | null
  source: 'timer' | 'manual' | 'activity'
}
interface Suggestion {
  work_date: string
  company_id: string
  activity_minutes: number
  logged_minutes: number
  suggested_minutes: number
}
interface MineData {
  can_report: boolean
  companies: Company[]
  running: Entry | null
  entries: Entry[]
  suggestions: Suggestion[]
}
interface ClientRow {
  company_id: string
  name: string
  nip: string | null
  minutes: number
  hours: number
  fee: number | null
  effective_rate: number | null
  labor_cost: number
  margin: number | null
  margin_pct: number | null
  minutes_without_rate: number
  status: PricingStatus
  by_user: { user_id: string; minutes: number; cost: number }[]
}
interface StaffRow {
  user_id: string
  name: string
  minutes: number
  hourly_cost: number | null
  cost: number
  clients: number
  days: number
}
interface ReportData {
  min_hourly_rate: number
  clients: ClientRow[]
  staff: StaffRow[]
  people: { id: string; name: string; hourly_cost: number | null }[]
  running: { user_id: string; company_id: string; started_at: string | null }[]
  total: { minutes: number; fee: number; cost: number }
}

const LAST_CLIENT_KEY = 'office-timer-last-client'
const zl = (n: number | null | undefined, digits = 0) =>
  n == null ? '—' : `${n.toLocaleString('pl-PL', { minimumFractionDigits: digits, maximumFractionDigits: digits })} zł`
const SOURCE_LABEL: Record<Entry['source'], string> = { timer: 'timer', manual: 'ręcznie', activity: 'z aktywności' }
const STATUS: Record<PricingStatus, { label: string; cls: string }> = {
  bad: { label: 'Źle wyceniony', cls: 'bg-red-100 text-red-800 dark:bg-red-500/20 dark:text-red-200' },
  warn: { label: 'Na granicy', cls: 'bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-200' },
  ok: { label: 'Dobrze wyceniony', cls: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-200' },
  no_fee: { label: 'Brak opłaty', cls: 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200' },
  no_time: { label: 'Brak czasu', cls: 'bg-muted text-muted-foreground' },
}

function elapsed(startedAt: string | null, now: number) {
  if (!startedAt) return '0:00:00'
  const s = Math.max(0, Math.floor((now - new Date(startedAt).getTime()) / 1000))
  return `${Math.floor(s / 3600)}:${String(Math.floor((s % 3600) / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`
}

function csvDownload(name: string, rows: (string | number | null)[][]) {
  const text = rows.map(r => r.map(v => `"${String(v ?? '').replace(/"/g, '""')}"`).join(';')).join('\r\n')
  const url = URL.createObjectURL(new Blob(['﻿' + text], { type: 'text/csv;charset=utf-8' }))
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  URL.revokeObjectURL(url)
}

/** Pole kwoty zapisywane po wyjściu z pola (Enter też zapisuje). */
function MoneyInput({ value, onSave, placeholder, className }: { value: number | null; onSave: (v: string) => Promise<void>; placeholder?: string; className?: string }) {
  const [v, setV] = useState(value == null ? '' : String(value))
  const [busy, setBusy] = useState(false)
  useEffect(() => setV(value == null ? '' : String(value)), [value])
  const save = async () => {
    if (v.trim() === (value == null ? '' : String(value))) return
    setBusy(true)
    try {
      await onSave(v)
    } finally {
      setBusy(false)
    }
  }
  return (
    <Input
      inputMode="decimal"
      value={v}
      disabled={busy}
      placeholder={placeholder}
      onChange={e => setV(e.target.value)}
      onBlur={save}
      onKeyDown={e => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
      className={className ?? 'h-8 w-28 text-right'}
    />
  )
}

export default function OfficeTimePage() {
  const { activeCompany } = useApp()
  const [month, setMonth] = useState(currentMonth)
  const months = useMemo(() => recentMonths(13, currentMonth()), [])
  const [mine, setMine] = useState<MineData | null>(null)
  const [report, setReport] = useState<ReportData | null>(null)
  const [tab, setTab] = useState('mine')
  const [now, setNow] = useState(() => Date.now())
  const [timerClient, setTimerClient] = useState('')
  const [timerNote, setTimerNote] = useState('')
  const [busy, setBusy] = useState<string | null>(null)
  const [manual, setManual] = useState({ company_id: '', work_date: warsawDate(), duration: '', note: '' })
  const [editing, setEditing] = useState<{ id: string; duration: string; note: string } | null>(null)

  const loadMine = useCallback(async () => {
    try {
      setMine(await api<MineData>(`/api/office/time?month=${month}`))
    } catch (e) {
      toast.error((e as Error).message)
    }
  }, [month])
  const loadReport = useCallback(async () => {
    try {
      setReport(await api<ReportData>(`/api/office/time?view=report&month=${month}`))
    } catch (e) {
      toast.error((e as Error).message)
    }
  }, [month])

  useEffect(() => {
    loadMine()
  }, [loadMine])
  useEffect(() => {
    if (mine?.can_report && tab !== 'mine') loadReport()
  }, [mine?.can_report, tab, loadReport])
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(t)
  }, [])

  // Domyślny klient timera: ostatnio mierzony, a gdy go nie ma – firma wybrana u góry
  useEffect(() => {
    if (!mine || timerClient) return
    let last = ''
    try {
      last = localStorage.getItem(LAST_CLIENT_KEY) ?? ''
    } catch {}
    const ok = (id: string | undefined) => !!id && mine.companies.some(c => c.id === id)
    const pick = ok(last) ? last : ok(activeCompany?.id) ? activeCompany!.id : ''
    if (pick) {
      setTimerClient(pick)
      setManual(m => (m.company_id ? m : { ...m, company_id: pick }))
    }
  }, [mine, activeCompany, timerClient])

  const companies = mine?.companies ?? []
  const options = useMemo(() => companies.map(c => ({ value: c.id, label: c.name, keywords: c.nip ?? '' })), [companies])
  const companyName = (id: string) => companies.find(c => c.id === id)?.name ?? report?.clients.find(c => c.company_id === id)?.name ?? '—'
  const personName = (id: string) => report?.people.find(p => p.id === id)?.name ?? '—'
  const myTotal = (mine?.entries ?? []).reduce((s, e) => s + e.minutes, 0)
  const myByClient = useMemo(() => {
    const m = new Map<string, number>()
    for (const e of mine?.entries ?? []) m.set(e.company_id, (m.get(e.company_id) ?? 0) + e.minutes)
    return [...m.entries()].sort((a, b) => b[1] - a[1])
  }, [mine])

  const post = async (key: string, body: Record<string, unknown>, ok?: string) => {
    setBusy(key)
    try {
      const r = await api<Record<string, unknown>>('/api/office/time', { method: 'POST', body: JSON.stringify(body) })
      if (ok) toast.success(ok)
      return r
    } catch (e) {
      toast.error((e as Error).message)
      return null
    } finally {
      setBusy(null)
    }
  }

  const start = async () => {
    if (!timerClient) return toast.error('Wybierz klienta')
    try {
      localStorage.setItem(LAST_CLIENT_KEY, timerClient)
    } catch {}
    const r = await post('timer', { action: 'start', company_id: timerClient, note: timerNote })
    if (!r) return
    const stopped = r.stopped as Entry | null
    toast.success(stopped ? `Zapisano ${formatMinutes(stopped.minutes)} (${companyName(stopped.company_id)}), timer liczy dla: ${companyName(timerClient)}` : `Timer liczy: ${companyName(timerClient)}`)
    setTimerNote('')
    loadMine()
  }
  const stop = async () => {
    const r = await post('timer', { action: 'stop', note: timerNote })
    if (!r) return
    const stopped = r.stopped as Entry
    toast.success(`Zapisano ${formatMinutes(stopped.minutes)} – ${companyName(stopped.company_id)}`)
    setTimerNote('')
    loadMine()
  }
  const addManual = async () => {
    if (!manual.company_id) return toast.error('Wybierz klienta')
    const r = await post('manual', { action: 'add', ...manual }, 'Dodano wpis')
    if (!r) return
    setManual(m => ({ ...m, duration: '', note: '' }))
    loadMine()
  }
  const addSuggestion = async (s: Suggestion) => {
    const r = await post(`sug|${s.work_date}|${s.company_id}`, { action: 'add', company_id: s.company_id, work_date: s.work_date, duration: s.suggested_minutes, source: 'activity', note: 'Z aktywności w panelu klienta' })
    if (r) loadMine()
  }
  const addAllSuggestions = async () => {
    for (const s of mine?.suggestions ?? []) {
      await api('/api/office/time', { method: 'POST', body: JSON.stringify({ action: 'add', company_id: s.company_id, work_date: s.work_date, duration: s.suggested_minutes, source: 'activity', note: 'Z aktywności w panelu klienta' }) }).catch(() => null)
    }
    toast.success('Dodano czas z aktywności')
    loadMine()
  }
  const saveEdit = async () => {
    if (!editing) return
    const r = await post(`edit|${editing.id}`, { action: 'update', id: editing.id, duration: editing.duration, note: editing.note })
    if (!r) return
    setEditing(null)
    loadMine()
  }
  const remove = async (e: Entry) => {
    if (!window.confirm(`Usunąć wpis ${formatMinutes(e.minutes)} (${companyName(e.company_id)}, ${e.work_date})?`)) return
    const r = await post(`del|${e.id}`, { action: 'delete', id: e.id })
    if (r) loadMine()
  }
  const saveFee = async (c: ClientRow, v: string) => {
    if (await post(`fee|${c.company_id}`, { action: 'fee', company_id: c.company_id, monthly_fee: v })) loadReport()
  }
  const saveRate = async (userId: string, v: string) => {
    if (await post(`rate|${userId}`, { action: 'rate', user_id: userId, hourly_cost: v })) loadReport()
  }
  const saveMinRate = async (v: string) => {
    if (await post('min', { action: 'min_rate', value: v })) loadReport()
  }

  const exportClients = () => {
    if (!report) return
    csvDownload(`rentownosc-klientow-${month}.csv`, [
      ['Klient', 'NIP', 'Godziny', 'Opłata miesięczna (zł)', 'Stawka efektywna (zł/h)', 'Koszt pracy (zł)', 'Marża (zł)', 'Marża (%)', 'Ocena'],
      ...report.clients.map(c => [c.name, c.nip, c.hours.toLocaleString('pl-PL'), c.fee, c.effective_rate, c.labor_cost, c.margin, c.margin_pct, STATUS[c.status].label]),
    ])
  }
  const exportStaff = () => {
    if (!report) return
    csvDownload(`czas-pracy-pracownikow-${month}.csv`, [
      ['Osoba', 'Godziny', 'Klienci', 'Dni pracy', 'Koszt godziny (zł)', 'Koszt razem (zł)'],
      ...report.staff.map(s => [s.name, (s.minutes / 60).toLocaleString('pl-PL', { maximumFractionDigits: 2 }), s.clients, s.days, s.hourly_cost, s.cost]),
    ])
  }

  const running = mine?.running ?? null
  const bad = (report?.clients ?? []).filter(c => c.status === 'bad')

  const myTime = (
    <div className="space-y-4">
      {/* Timer */}
      <Card className={running ? 'border-emerald-400 dark:border-emerald-600' : undefined}>
        <CardContent className="flex flex-col gap-3 p-4 lg:flex-row lg:items-center">
          <div className="flex items-center gap-3">
            <Timer className={`h-8 w-8 ${running ? 'animate-pulse text-emerald-600' : 'text-muted-foreground'}`} />
            <div>
              <div className="font-mono text-2xl font-semibold tabular-nums">{running ? elapsed(running.started_at, now) : '0:00:00'}</div>
              <div className="text-xs text-muted-foreground">{running ? `Liczy: ${companyName(running.company_id)}` : 'Timer zatrzymany'}</div>
            </div>
          </div>
          <div className="flex flex-1 flex-col gap-2 sm:flex-row">
            <SearchableSelect options={options} value={timerClient} onChange={setTimerClient} placeholder="Wybierz klienta…" searchPlaceholder="Szukaj klienta lub NIP…" className="sm:w-72" aria-label="Klient" />
            <Input value={timerNote} onChange={e => setTimerNote(e.target.value)} placeholder="Co robisz? (opcjonalnie)" className="sm:flex-1" />
          </div>
          <div className="flex gap-2">
            {running && running.company_id !== timerClient && timerClient ? (
              <Button onClick={start} disabled={busy === 'timer'} variant="outline">
                <Play className="mr-1 h-4 w-4" /> Przełącz na tego klienta
              </Button>
            ) : null}
            {running ? (
              <Button onClick={stop} disabled={busy === 'timer'} variant="destructive">
                {busy === 'timer' ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <Pause className="mr-1 h-4 w-4" />} Stop
              </Button>
            ) : (
              <Button onClick={start} disabled={busy === 'timer' || !timerClient}>
                {busy === 'timer' ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <Play className="mr-1 h-4 w-4" />} Start
              </Button>
            )}
          </div>
        </CardContent>
      </Card>

      {/* Ręczny wpis */}
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="flex items-center gap-2 text-base">
            Dodaj czas ręcznie
            <InfoTip>Czas wpiszesz jako minuty (45), godziny i minuty (1:30) albo godziny (1,5 h).</InfoTip>
          </CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
          <SearchableSelect options={options} value={manual.company_id} onChange={v => setManual(m => ({ ...m, company_id: v }))} placeholder="Klient…" searchPlaceholder="Szukaj klienta lub NIP…" className="sm:w-64" aria-label="Klient" />
          <Input type="date" value={manual.work_date} max={warsawDate()} onChange={e => setManual(m => ({ ...m, work_date: e.target.value }))} className="sm:w-40" aria-label="Data" />
          <Input value={manual.duration} onChange={e => setManual(m => ({ ...m, duration: e.target.value }))} placeholder="Czas, np. 1:30" className="sm:w-32" aria-label="Czas" />
          <Input value={manual.note} onChange={e => setManual(m => ({ ...m, note: e.target.value }))} placeholder="Opis (opcjonalnie)" className="sm:flex-1" onKeyDown={e => e.key === 'Enter' && addManual()} />
          <Button onClick={addManual} disabled={busy === 'manual'}>
            <Plus className="mr-1 h-4 w-4" /> Dodaj
          </Button>
        </CardContent>
      </Card>

      {/* Podpowiedzi z aktywności */}
      {(mine?.suggestions.length ?? 0) > 0 && (
        <Card className="border-sky-200 dark:border-sky-800">
          <CardHeader className="flex flex-row items-center justify-between gap-2 pb-2">
            <CardTitle className="flex items-center gap-2 text-base">
              <Sparkles className="h-4 w-4 text-sky-600" /> Podpowiedzi z aktywności w panelu klienta
              <InfoTip>Program liczy, ile czasu faktycznie pracowałaś w panelu każdego klienta (klikanie, pisanie, przewijanie). Podpowiedź to ten czas minus to, co już zapisałaś danego dnia. Praca poza programem (telefony, papiery) się tu nie liczy – dopisz ją ręcznie.</InfoTip>
            </CardTitle>
            <Button size="sm" variant="outline" onClick={addAllSuggestions}>
              Dodaj wszystkie
            </Button>
          </CardHeader>
          <CardContent className="overflow-x-auto p-0">
            <table className="w-full text-sm">
              <thead className="text-left text-xs text-muted-foreground">
                <tr className="border-b">
                  <th className="p-2 font-medium">Dzień</th>
                  <th className="p-2 font-medium">Klient</th>
                  <th className="p-2 text-right font-medium">Aktywność</th>
                  <th className="p-2 text-right font-medium">Zapisane</th>
                  <th className="p-2" />
                </tr>
              </thead>
              <tbody>
                {mine!.suggestions.map(s => (
                  <tr key={`${s.work_date}|${s.company_id}`} className="border-b last:border-0">
                    <td className="p-2 whitespace-nowrap">{s.work_date}</td>
                    <td className="p-2">{companyName(s.company_id)}</td>
                    <td className="p-2 text-right whitespace-nowrap">{formatMinutes(s.activity_minutes)}</td>
                    <td className="p-2 text-right whitespace-nowrap text-muted-foreground">{formatMinutes(s.logged_minutes)}</td>
                    <td className="p-2 text-right">
                      <Button size="sm" variant="secondary" disabled={busy === `sug|${s.work_date}|${s.company_id}`} onClick={() => addSuggestion(s)}>
                        Dodaj {formatMinutes(s.suggested_minutes)}
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </CardContent>
        </Card>
      )}

      {/* Moje wpisy */}
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-base">
            Mój czas w {monthLabelLower(month)}: {formatMinutes(myTotal)}
          </CardTitle>
          {myByClient.length > 0 && (
            <div className="flex flex-wrap gap-1.5 pt-1">
              {myByClient.map(([id, m]) => (
                <Badge key={id} variant="outline" className="font-normal">
                  {companyName(id)}: {formatMinutes(m)}
                </Badge>
              ))}
            </div>
          )}
        </CardHeader>
        <CardContent className="overflow-x-auto p-0">
          {!mine ? (
            <div className="flex justify-center p-6">
              <Loader2 className="h-5 w-5 animate-spin" />
            </div>
          ) : mine.entries.length === 0 ? (
            <p className="p-4 text-sm text-muted-foreground">Brak wpisów w tym miesiącu. Włącz timer albo dodaj czas ręcznie.</p>
          ) : (
            <table className="w-full text-sm">
              <thead className="text-left text-xs text-muted-foreground">
                <tr className="border-b">
                  <th className="p-2 font-medium">Dzień</th>
                  <th className="p-2 font-medium">Klient</th>
                  <th className="p-2 text-right font-medium">Czas</th>
                  <th className="p-2 font-medium">Opis</th>
                  <th className="p-2 font-medium">Źródło</th>
                  <th className="p-2" />
                </tr>
              </thead>
              <tbody>
                {mine.entries.map(e =>
                  editing?.id === e.id ? (
                    <tr key={e.id} className="border-b bg-muted/40">
                      <td className="p-2 whitespace-nowrap">{e.work_date}</td>
                      <td className="p-2">{companyName(e.company_id)}</td>
                      <td className="p-2 text-right">
                        <Input value={editing.duration} onChange={x => setEditing({ ...editing, duration: x.target.value })} className="ml-auto h-8 w-24" aria-label="Czas" />
                      </td>
                      <td className="p-2" colSpan={2}>
                        <Input value={editing.note} onChange={x => setEditing({ ...editing, note: x.target.value })} className="h-8" aria-label="Opis" onKeyDown={x => x.key === 'Enter' && saveEdit()} />
                      </td>
                      <td className="p-2 text-right whitespace-nowrap">
                        <Button size="sm" onClick={saveEdit} disabled={busy === `edit|${e.id}`}>
                          Zapisz
                        </Button>
                        <Button size="sm" variant="ghost" onClick={() => setEditing(null)}>
                          Anuluj
                        </Button>
                      </td>
                    </tr>
                  ) : (
                    <tr key={e.id} className="border-b last:border-0">
                      <td className="p-2 whitespace-nowrap">{e.work_date}</td>
                      <td className="p-2">{companyName(e.company_id)}</td>
                      <td className="p-2 text-right whitespace-nowrap font-medium">{formatMinutes(e.minutes)}</td>
                      <td className="p-2 text-muted-foreground">{e.note}</td>
                      <td className="p-2 text-xs text-muted-foreground">{SOURCE_LABEL[e.source]}</td>
                      <td className="p-2 text-right whitespace-nowrap">
                        <Button size="icon" variant="ghost" className="h-7 w-7" title="Popraw" onClick={() => setEditing({ id: e.id, duration: `${Math.floor(e.minutes / 60)}:${String(e.minutes % 60).padStart(2, '0')}`, note: e.note ?? '' })}>
                          <Pencil className="h-3.5 w-3.5" />
                        </Button>
                        <Button size="icon" variant="ghost" className="h-7 w-7" title="Usuń" onClick={() => remove(e)}>
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </td>
                    </tr>
                  ),
                )}
              </tbody>
            </table>
          )}
        </CardContent>
      </Card>
    </div>
  )

  const loading = (
    <div className="flex justify-center p-10">
      <Loader2 className="h-6 w-6 animate-spin" />
    </div>
  )

  const profit = !report ? (
    loading
  ) : (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[
          ['Godziny razem', formatMinutes(report.total.minutes)],
          ['Opłaty klientów', zl(report.total.fee)],
          ['Koszt pracy', zl(report.total.cost)],
          ['Marża', zl(report.total.fee - report.total.cost)],
        ].map(([l, v]) => (
          <Card key={l}>
            <CardContent className="p-3">
              <div className="text-xs text-muted-foreground">{l}</div>
              <div className="text-lg font-semibold">{v}</div>
            </CardContent>
          </Card>
        ))}
      </div>

      {bad.length > 0 && (
        <div className="flex items-start gap-2 rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-200">
          <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" />
          <div>
            <b>Źle wycenieni klienci ({bad.length}):</b> {bad.map(c => `${c.name} (${zl(c.effective_rate)}/h)`).join(', ')}. Stawka poniżej {zl(report.min_hourly_rate)}/h albo opłata nie pokrywa kosztu pracy – warto podnieść cenę albo ograniczyć zakres.
          </div>
        </div>
      )}

      <Card>
        <CardHeader className="flex flex-col gap-2 pb-2 sm:flex-row sm:items-center sm:justify-between">
          <CardTitle className="flex items-center gap-2 text-base">
            Rentowność klientów – {monthLabelLower(month)}
            <InfoTip>
              Stawka efektywna = opłata miesięczna ÷ godziny pracy biura przy kliencie. Koszt pracy = godziny każdej osoby × jej koszt godziny (zakładka „Pracownicy”). Marża = opłata − koszt pracy. „Źle wyceniony”: stawka poniżej progu albo strata; „Na granicy”: stawka do {Math.round((WARN_FACTOR - 1) * 100)}% powyżej progu. Czas liczy się z zatrzymanych timerów i wpisów.
            </InfoTip>
          </CardTitle>
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <span className="text-muted-foreground">Próg stawki (zł/h)</span>
            <MoneyInput value={report.min_hourly_rate} onSave={saveMinRate} className="h-8 w-20 text-right" />
            <Button size="sm" variant="outline" onClick={exportClients}>
              <Download className="mr-1 h-4 w-4" /> CSV
            </Button>
          </div>
        </CardHeader>
        <CardContent className="overflow-x-auto p-0">
          <table className="w-full text-sm">
            <thead className="text-left text-xs text-muted-foreground">
              <tr className="border-b">
                <th className="p-2 font-medium">Klient</th>
                <th className="p-2 text-right font-medium">Godziny</th>
                <th className="p-2 text-right font-medium">Opłata miesięczna</th>
                <th className="p-2 text-right font-medium">Stawka efektywna</th>
                <th className="p-2 text-right font-medium">Koszt pracy</th>
                <th className="p-2 text-right font-medium">Marża</th>
                <th className="p-2 font-medium">Ocena</th>
              </tr>
            </thead>
            <tbody>
              {report.clients.map(c => (
                <tr key={c.company_id} className={`border-b align-top last:border-0 ${c.status === 'bad' ? 'bg-red-50/70 dark:bg-red-950/30' : ''}`}>
                  <td className="p-2">
                    <div className="font-medium">{c.name}</div>
                    {c.by_user.length > 0 && <div className="text-xs text-muted-foreground">{c.by_user.map(b => `${personName(b.user_id)} ${formatMinutes(b.minutes)}`).join(' · ')}</div>}
                  </td>
                  <td className="p-2 text-right whitespace-nowrap">{c.minutes ? formatMinutes(c.minutes) : '—'}</td>
                  <td className="p-2 text-right">
                    <MoneyInput value={c.fee} onSave={v => saveFee(c, v)} placeholder="zł / mies." className="ml-auto h-8 w-28 text-right" />
                  </td>
                  <td className={`p-2 text-right whitespace-nowrap font-medium ${c.status === 'bad' ? 'text-red-700 dark:text-red-300' : ''}`}>{c.effective_rate == null ? '—' : `${zl(c.effective_rate)}/h`}</td>
                  <td className="p-2 text-right whitespace-nowrap">
                    {zl(c.labor_cost)}
                    {c.minutes_without_rate > 0 && (
                      <div className="text-xs text-amber-700 dark:text-amber-300" title="Część czasu bez kosztu godziny – uzupełnij w zakładce Pracownicy">
                        bez stawki: {formatMinutes(c.minutes_without_rate)}
                      </div>
                    )}
                  </td>
                  <td className={`p-2 text-right whitespace-nowrap ${c.margin != null && c.margin < 0 ? 'text-red-700 dark:text-red-300' : ''}`}>
                    {zl(c.margin)}
                    {c.margin_pct != null && <div className="text-xs text-muted-foreground">{c.margin_pct.toLocaleString('pl-PL', { maximumFractionDigits: 0 })}%</div>}
                  </td>
                  <td className="p-2">
                    <span className={`inline-block rounded px-2 py-0.5 text-xs font-medium whitespace-nowrap ${STATUS[c.status].cls}`}>{STATUS[c.status].label}</span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </CardContent>
      </Card>
    </div>
  )

  const staff = !report ? (
    loading
  ) : (
    <Card>
      <CardHeader className="flex flex-col gap-2 pb-2 sm:flex-row sm:items-center sm:justify-between">
        <CardTitle className="flex items-center gap-2 text-base">
          Czas pracy pracowników – {monthLabelLower(month)}
          <InfoTip>Suma zapisanego czasu każdej osoby biura przy klientach. „Koszt godziny” (np. pensja z narzutami ÷ godziny pracy w miesiącu) służy do liczenia kosztu pracy i marży klientów; widzi go tylko właściciel biura.</InfoTip>
        </CardTitle>
        <Button size="sm" variant="outline" onClick={exportStaff}>
          <Download className="mr-1 h-4 w-4" /> CSV
        </Button>
      </CardHeader>
      <CardContent className="overflow-x-auto p-0">
        <table className="w-full text-sm">
          <thead className="text-left text-xs text-muted-foreground">
            <tr className="border-b">
              <th className="p-2 font-medium">Osoba</th>
              <th className="p-2 text-right font-medium">Godziny</th>
              <th className="p-2 text-right font-medium">Klienci</th>
              <th className="p-2 text-right font-medium">Dni pracy</th>
              <th className="p-2 text-right font-medium">Koszt godziny (zł)</th>
              <th className="p-2 text-right font-medium">Koszt razem</th>
              <th className="p-2 font-medium">Teraz</th>
            </tr>
          </thead>
          <tbody>
            {report.staff.map(s => {
              const run = report.running.find(r => r.user_id === s.user_id)
              return (
                <tr key={s.user_id} className="border-b last:border-0">
                  <td className="p-2 font-medium">{s.name}</td>
                  <td className="p-2 text-right whitespace-nowrap">{formatMinutes(s.minutes)}</td>
                  <td className="p-2 text-right">{s.clients}</td>
                  <td className="p-2 text-right">{s.days}</td>
                  <td className="p-2 text-right">
                    <MoneyInput value={s.hourly_cost} onSave={v => saveRate(s.user_id, v)} placeholder="zł/h" className="ml-auto h-8 w-24 text-right" />
                  </td>
                  <td className="p-2 text-right whitespace-nowrap">{s.hourly_cost == null ? '—' : zl(s.cost)}</td>
                  <td className="p-2 text-xs">{run ? <span className="text-emerald-700 dark:text-emerald-300">timer: {companyName(run.company_id)} ({elapsed(run.started_at, now)})</span> : <span className="text-muted-foreground">—</span>}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </CardContent>
    </Card>
  )

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <h1 className="flex items-center gap-2 text-2xl font-bold">
          <Timer className="h-6 w-6" />
          Czas pracy i rentowność
          <InfoTip icon="help" label="Co tu widać?">
            Timer i ręczne wpisy czasu pracy przy każdym kliencie. Właściciel biura widzi też rentowność klientów (godziny, opłata, stawka godzinowa, koszt pracy, marża) i rozliczenie czasu pracowników. Pracownik biura widzi tylko swój czas.
          </InfoTip>
        </h1>
        <div className="flex flex-wrap gap-2">
          <Select value={month} onValueChange={setMonth}>
            <SelectTrigger className="w-[200px]">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {months.map(p => (
                <SelectItem key={p.value} value={p.value}>
                  Miesiąc: {p.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Button variant="outline" asChild>
            <Link href="/companies">Moi klienci</Link>
          </Button>
        </div>
      </div>

      {mine?.can_report ? (
        <Tabs value={tab} onValueChange={setTab}>
          <TabsList>
            <TabsTrigger value="mine">Mój czas</TabsTrigger>
            <TabsTrigger value="profit">Rentowność klientów</TabsTrigger>
            <TabsTrigger value="staff">Pracownicy</TabsTrigger>
          </TabsList>
          <TabsContent value="mine" className="mt-4">
            {myTime}
          </TabsContent>
          <TabsContent value="profit" className="mt-4">
            {profit}
          </TabsContent>
          <TabsContent value="staff" className="mt-4">
            {staff}
          </TabsContent>
        </Tabs>
      ) : (
        myTime
      )}
    </div>
  )
}

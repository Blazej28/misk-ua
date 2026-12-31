'use client'

import { APP_LOCALE } from '@/lib/country'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { newRequestKey } from '@/lib/http/request-key'
import Link from 'next/link'
import { Download, Loader2, MousePointerClick, Pencil, Plus, Timer, Trash2, TriangleAlert, Users } from 'lucide-react'
import { toast } from 'sonner'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { SearchableSelect } from '@/components/ui/searchable-select'
import { api } from '@/lib/http/client'
import { InfoTip } from '@/components/personal/info-tip'
import { TimeApprovalDialog } from '@/components/office/time-approval-dialog'
import { DocumentCounters } from '@/components/office/document-counters'
import { useApp } from '@/lib/context'
import { OfficeCompanyBar, useOfficeCompany } from '@/lib/office/use-office-company'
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
  source: 'timer' | 'manual' | 'activity' | 'meeting' | 'phone'
}
interface AutoRow {
  company_id: string
  work_date: string
  seconds: number
}
interface MineData {
  can_report: boolean
  companies: Company[]
  entries: Entry[]
  auto: AutoRow[]
  tracked_companies: string[]
}
interface ClientRow {
  company_id: string
  name: string
  nip: string | null
  minutes: number
  hours: number
  /** Opłata miesięczna z umowy (wpisuje właściciel) */
  fee: number | null
  /** Podstawa marży: wystawione faktury albo – gdy ich jeszcze nie ma – opłata miesięczna */
  revenue: number | null
  revenue_source: 'invoices' | 'fee' | null
  invoiced: number | null
  invoices: { id: string; number: string | null; net: number }[]
  approved_minutes: number | null
  effective_rate: number | null
  labor_cost: number
  margin: number | null
  margin_pct: number | null
  minutes_without_rate: number
  status: PricingStatus
  auto_minutes: number
  extra_minutes: number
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
  total: {
    minutes: number
    fee: number
    revenue: number
    invoiced: number
    cost: number
    minutes_without_rate: number
  }
  /** Jest firma biura, więc czas z licznika można zatwierdzić do faktury */
  can_approve: boolean
}

const zl = (n: number | null | undefined, digits = 0) =>
  n == null ? '—' : `${n.toLocaleString('uk-UA', { minimumFractionDigits: digits, maximumFractionDigits: digits })} грн`
const SOURCE_LABEL: Record<Entry['source'], string> = {
  meeting: 'Spotkanie',
  phone: 'Telefon / rozmowa',
  manual: 'Inna praca',
  timer: 'Timer',
  activity: 'Z aktywności',
}
const KINDS: Entry['source'][] = ['meeting', 'phone', 'manual']
const STATUS: Record<PricingStatus, { label: string; cls: string }> = {
  bad: { label: 'Źle wyceniony', cls: 'bg-red-100 text-red-800 dark:bg-red-500/20 dark:text-red-200' },
  warn: { label: 'Na granicy', cls: 'bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-200' },
  ok: {
    label: 'Dobrze wyceniony',
    cls: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-200',
  },
  no_fee: { label: 'Brak opłaty', cls: 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200' },
  no_time: { label: 'Brak czasu', cls: 'bg-muted text-muted-foreground' },
  no_cost: {
    label: 'Brak kosztu godziny',
    cls: 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200',
  },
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
function MoneyInput({
  value,
  onSave,
  placeholder,
  className,
}: {
  value: number | null
  onSave: (v: string) => Promise<void>
  placeholder?: string
  className?: string
}) {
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
  const [busy, setBusy] = useState<string | null>(null)
  const [approving, setApproving] = useState<ClientRow | null>(null)
  const [manual, setManual] = useState({
    company_id: '',
    work_date: warsawDate(),
    duration: '',
    note: '',
    source: 'meeting' as Entry['source'],
  })
  const [editing, setEditing] = useState<{
    id: string
    duration: string
    note: string
    source: Entry['source']
  } | null>(null)
  // Firma biura nie liczy się jako klient (inne firmy, w których osoba jest Właścicielem, zostają klientami)
  const officeState = useOfficeCompany()
  const officeId = officeState.office?.id ?? ''
  const officeReady = !officeState.loading
  // ?tab=counters – link z Panelu księgowej prosto do „Liczników dokumentów”; ?miesiac=RRRR-MM – od razu ten miesiąc
  useEffect(() => {
    const q = new URLSearchParams(window.location.search)
    const t = q.get('tab')
    const m = q.get('miesiac')
    if (m && months.some(x => x.value === m)) setMonth(m)
    if (t && ['mine', 'counters', 'profit', 'staff'].includes(t)) setTab(t)
  }, [months])

  const loadMine = useCallback(async () => {
    try {
      setMine(await api<MineData>(`/api/office/time?month=${month}&office=${encodeURIComponent(officeId)}`))
    } catch (e) {
      toast.error((e as Error).message)
    }
  }, [month, officeId])
  const loadReport = useCallback(async () => {
    try {
      setReport(
        await api<ReportData>(`/api/office/time?view=report&month=${month}&office=${encodeURIComponent(officeId)}`),
      )
    } catch (e) {
      toast.error((e as Error).message)
    }
  }, [month, officeId])

  useEffect(() => {
    if (officeReady) loadMine()
  }, [loadMine, officeReady])
  useEffect(() => {
    if (mine?.can_report && (tab === 'profit' || tab === 'staff')) loadReport()
  }, [mine?.can_report, tab, loadReport])
  // Domyślny klient w formularzu: firma wybrana u góry
  useEffect(() => {
    if (!mine || manual.company_id) return
    if (activeCompany?.id && mine.companies.some(c => c.id === activeCompany.id))
      setManual(m => ({ ...m, company_id: activeCompany.id }))
  }, [mine, activeCompany, manual.company_id])

  const companies = mine?.companies ?? []
  const options = useMemo(
    () => companies.map(c => ({ value: c.id, label: c.name, keywords: c.nip ?? '' })),
    [companies],
  )
  const companyName = (id: string) =>
    companies.find(c => c.id === id)?.name ?? report?.clients.find(c => c.company_id === id)?.name ?? '—'
  const personName = (id: string) => report?.people.find(p => p.id === id)?.name ?? '—'
  // Zaokrąglamy sumę, nie każdy dzień osobno
  const myAuto = Math.round((mine?.auto ?? []).reduce((s, r) => s + r.seconds, 0) / 60)
  const myExtra = (mine?.entries ?? []).reduce((s, e) => s + e.minutes, 0)
  const myByClient = useMemo(() => {
    const m = new Map<string, { auto: number; extra: number }>()
    for (const r of mine?.auto ?? []) {
      const c = m.get(r.company_id) ?? { auto: 0, extra: 0 }
      c.auto += r.seconds
      m.set(r.company_id, c)
    }
    for (const e of mine?.entries ?? []) {
      const c = m.get(e.company_id) ?? { auto: 0, extra: 0 }
      c.extra += e.minutes
      m.set(e.company_id, c)
    }
    return [...m.entries()]
      .map(([id, v]) => [id, { auto: Math.round(v.auto / 60), extra: v.extra }] as const)
      .filter(([, v]) => v.auto + v.extra > 0)
      .sort((a, b) => b[1].auto + b[1].extra - (a[1].auto + a[1].extra))
  }, [mine])

  const post = async (key: string, body: Record<string, unknown>, ok?: string) => {
    setBusy(key)
    try {
      const r = await api<Record<string, unknown>>('/api/office/time', {
        method: 'POST',
        body: JSON.stringify({ ...body, office: officeId || null }),
      })
      if (ok) toast.success(ok)
      return r
    } catch (e) {
      toast.error((e as Error).message)
      return null
    } finally {
      setBusy(null)
    }
  }

  // Ten sam klucz przy ponowieniu: wpis zapisze się raz
  const manualKey = useRef(newRequestKey())
  const addManual = async () => {
    if (!manual.company_id) return toast.error('Wybierz klienta')
    const r = await post('manual', { action: 'add', ...manual, request_key: manualKey.current }, 'Dodano czas')
    if (!r) return
    manualKey.current = newRequestKey()
    setManual(m => ({ ...m, duration: '', note: '' }))
    loadMine()
  }
  const saveEdit = async () => {
    if (!editing) return
    const r = await post(`edit|${editing.id}`, {
      action: 'update',
      id: editing.id,
      duration: editing.duration,
      note: editing.note,
      source: editing.source,
    })
    if (!r) return
    setEditing(null)
    loadMine()
  }
  const remove = async (e: Entry) => {
    if (!window.confirm(`Usunąć wpis ${formatMinutes(e.minutes)} (${companyName(e.company_id)}, ${e.work_date})?`))
      return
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
      [
        'Klient',
        'NIP',
        'Godziny',
        'W programie (h)',
        'Spotkania i poza programem (h)',
        'Opłata miesięczna (грн)',
        'Stawka efektywna (грн/год)',
        'Koszt pracy (грн)',
        'Marża (грн)',
        'Marża (%)',
        'Ocena',
      ],
      ...report.clients.map(c => [
        c.name,
        c.nip,
        c.hours.toLocaleString(APP_LOCALE),
        (c.auto_minutes / 60).toLocaleString(APP_LOCALE, { maximumFractionDigits: 2 }),
        (c.extra_minutes / 60).toLocaleString(APP_LOCALE, { maximumFractionDigits: 2 }),
        c.fee,
        c.invoiced,
        c.revenue_source === 'invoices' ? 'faktury' : c.revenue_source === 'fee' ? 'opłata miesięczna' : '',
        c.approved_minutes === null
          ? null
          : (c.approved_minutes / 60).toLocaleString(APP_LOCALE, { maximumFractionDigits: 2 }),
        c.effective_rate,
        c.labor_cost,
        c.margin,
        c.margin_pct,
        STATUS[c.status].label,
      ]),
    ])
  }
  const exportStaff = () => {
    if (!report) return
    csvDownload(`czas-pracy-pracownikow-${month}.csv`, [
      ['Osoba', 'Godziny', 'Klienci', 'Dni pracy', 'Koszt godziny (грн)', 'Koszt razem (грн)'],
      ...report.staff.map(s => [
        s.name,
        (s.minutes / 60).toLocaleString(APP_LOCALE, { maximumFractionDigits: 2 }),
        s.clients,
        s.days,
        s.hourly_cost,
        s.cost,
      ]),
    ])
  }

  // Bez faktury za ten miesiąc marża jest prognozą z opłaty miesięcznej
  const byFee = (report?.clients ?? []).filter(c => c.revenue_source === 'fee' && c.minutes > 0).length
  const bad = (report?.clients ?? []).filter(c => c.status === 'bad')

  const myTime = (
    <div className="space-y-4">
      {/* Czas liczony automatycznie */}
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="flex flex-wrap items-center gap-2 text-base">
            <MousePointerClick className="h-4 w-4 text-emerald-700 dark:text-emerald-400" /> Mój czas przy klientach w{' '}
            {monthLabelLower(month)}: {formatMinutes(myAuto + myExtra)}
            <InfoTip>
              Czas liczy się sam: od przełączenia u góry na firmę klienta, dopóki okno programu jest otwarte na
              wierzchu. Po 5 minutach bez ruchu myszy i klawiatury licznik staje (odejście od komputera) i rusza z
              powrotem po powrocie. Zielony licznik w górnym pasku pokazuje dzisiejszy czas przy wybranym kliencie.
              Własna firma biura się nie liczy. Spotkania, telefony i pracę poza programem dopisz niżej.
            </InfoTip>
          </CardTitle>
          <p className="text-xs text-muted-foreground">
            W programie (automatycznie): {formatMinutes(myAuto)} · Spotkania i praca poza programem:{' '}
            {formatMinutes(myExtra)}
          </p>
        </CardHeader>
        <CardContent className="overflow-x-auto p-0">
          {!mine ? (
            <div className="flex justify-center p-6">
              <Loader2 className="h-5 w-5 animate-spin" />
            </div>
          ) : myByClient.length === 0 ? (
            <p className="p-4 text-sm text-muted-foreground">
              Jeszcze nic. Wybierz u góry firmę klienta i pracuj – czas zacznie się liczyć sam.
            </p>
          ) : (
            <table className="w-full text-sm">
              <thead className="text-left text-xs text-muted-foreground">
                <tr className="border-b">
                  <th className="p-2 font-medium">Klient</th>
                  <th className="p-2 text-right font-medium">W programie</th>
                  <th className="p-2 text-right font-medium">Spotkania i poza programem</th>
                  <th className="p-2 text-right font-medium">Razem</th>
                </tr>
              </thead>
              <tbody>
                {myByClient.map(([id, v]) => (
                  <tr key={id} className="border-b last:border-0">
                    <td className="p-2">{companyName(id)}</td>
                    <td className="p-2 text-right whitespace-nowrap">{v.auto ? formatMinutes(v.auto) : '—'}</td>
                    <td className="p-2 text-right whitespace-nowrap">{v.extra ? formatMinutes(v.extra) : '—'}</td>
                    <td className="p-2 text-right whitespace-nowrap font-medium">{formatMinutes(v.auto + v.extra)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </CardContent>
      </Card>

      {/* Spotkania i czas poza programem */}
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="flex items-center gap-2 text-base">
            <Users className="h-4 w-4" /> Spotkania i czas poza programem
            <InfoTip>
              Spotkanie w biurze, rozmowa telefoniczna, praca na papierach – wszystko, czego program sam nie policzy.
              Czas wpiszesz jako minuty (30), godziny i minuty (1:30) albo godziny (1,5 h).
            </InfoTip>
          </CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
          <SearchableSelect
            options={options}
            value={manual.company_id}
            onChange={v => setManual(m => ({ ...m, company_id: v }))}
            placeholder="Klient…"
            searchPlaceholder="Szukaj klienta lub NIP…"
            className="sm:w-64"
            aria-label="Klient"
          />
          <Select value={manual.source} onValueChange={v => setManual(m => ({ ...m, source: v as Entry['source'] }))}>
            <SelectTrigger className="sm:w-48" aria-label="Rodzaj">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {KINDS.map(k => (
                <SelectItem key={k} value={k}>
                  {SOURCE_LABEL[k]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Input
            type="date"
            value={manual.work_date}
            max={warsawDate()}
            onChange={e => setManual(m => ({ ...m, work_date: e.target.value }))}
            className="sm:w-40"
            aria-label="Data"
          />
          <div className="flex gap-1">
            {['30', '1:00', '1:30'].map(d => (
              <Button
                key={d}
                type="button"
                size="sm"
                variant={manual.duration === d ? 'secondary' : 'outline'}
                onClick={() => setManual(m => ({ ...m, duration: d }))}
              >
                {d === '30' ? '30 min' : d === '1:00' ? '1 h' : '1,5 h'}
              </Button>
            ))}
          </div>
          <Input
            value={manual.duration}
            onChange={e => setManual(m => ({ ...m, duration: e.target.value }))}
            placeholder="Czas, np. 45"
            className="sm:w-28"
            aria-label="Czas"
          />
          <Input
            value={manual.note}
            onChange={e => setManual(m => ({ ...m, note: e.target.value }))}
            placeholder="Opis (opcjonalnie)"
            className="sm:flex-1"
            onKeyDown={e => e.key === 'Enter' && addManual()}
          />
          <Button onClick={addManual} disabled={busy === 'manual'}>
            <Plus className="mr-1 h-4 w-4" /> Dodaj
          </Button>
        </CardContent>
      </Card>

      {/* Moje dodatkowe wpisy */}
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-base">
            Moje spotkania i wpisy w {monthLabelLower(month)}: {formatMinutes(myExtra)}
          </CardTitle>
        </CardHeader>
        <CardContent className="overflow-x-auto p-0">
          {!mine ? (
            <div className="flex justify-center p-6">
              <Loader2 className="h-5 w-5 animate-spin" />
            </div>
          ) : mine.entries.length === 0 ? (
            <p className="p-4 text-sm text-muted-foreground">Brak spotkań i dodatkowych wpisów w tym miesiącu.</p>
          ) : (
            <table className="w-full text-sm">
              <thead className="text-left text-xs text-muted-foreground">
                <tr className="border-b">
                  <th className="p-2 font-medium">Dzień</th>
                  <th className="p-2 font-medium">Klient</th>
                  <th className="p-2 text-right font-medium">Czas</th>
                  <th className="p-2 font-medium">Opis</th>
                  <th className="p-2 font-medium">Rodzaj</th>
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
                        <Input
                          value={editing.duration}
                          onChange={x => setEditing({ ...editing, duration: x.target.value })}
                          className="ml-auto h-8 w-24"
                          aria-label="Czas"
                        />
                      </td>
                      <td className="p-2">
                        <Input
                          value={editing.note}
                          onChange={x => setEditing({ ...editing, note: x.target.value })}
                          className="h-8"
                          aria-label="Opis"
                          onKeyDown={x => x.key === 'Enter' && saveEdit()}
                        />
                      </td>
                      <td className="p-2">
                        <Select
                          value={editing.source}
                          onValueChange={v => setEditing({ ...editing, source: v as Entry['source'] })}
                        >
                          <SelectTrigger className="h-8 w-40" aria-label="Rodzaj">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            {(KINDS.includes(editing.source) ? KINDS : [editing.source, ...KINDS]).map(k => (
                              <SelectItem key={k} value={k}>
                                {SOURCE_LABEL[k]}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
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
                      <td className="p-2 text-xs">{SOURCE_LABEL[e.source]}</td>
                      <td className="p-2 text-right whitespace-nowrap">
                        <Button
                          size="icon"
                          variant="ghost"
                          className="h-7 w-7"
                          title="Popraw"
                          onClick={() =>
                            setEditing({
                              id: e.id,
                              duration: `${Math.floor(e.minutes / 60)}:${String(e.minutes % 60).padStart(2, '0')}`,
                              note: e.note ?? '',
                              source: e.source,
                            })
                          }
                        >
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
          ['Godziny razem', formatMinutes(report.total.minutes), ''],
          ['Zafakturowano netto', zl(report.total.invoiced), `opłaty miesięczne: ${zl(report.total.fee)}`],
          ['Koszt pracy', zl(report.total.cost), ''],
          [
            'Marża',
            report.total.minutes_without_rate > 0 ? '—' : zl(report.total.revenue - report.total.cost),
            byFee > 0 ? `klienci jeszcze bez faktury, liczeni z opłaty: ${byFee}` : '',
          ],
        ].map(([l, v, sub]) => (
          <Card key={l}>
            <CardContent className="p-3">
              <div className="text-xs text-muted-foreground">{l}</div>
              <div className="text-lg font-semibold">{v}</div>
              {sub && <div className="text-xs text-muted-foreground">{sub}</div>}
            </CardContent>
          </Card>
        ))}
      </div>

      {report.total.minutes_without_rate > 0 && (
        <p className="text-sm text-amber-700 dark:text-amber-300">
          Bez kosztu godziny jest {formatMinutes(report.total.minutes_without_rate)} pracy, więc marży i oceny jeszcze
          nie liczymy. Uzupełnij „Koszt godziny” w zakładce „Pracownicy”.
        </p>
      )}

      {bad.length > 0 && (
        <div className="flex items-start gap-2 rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-200">
          <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" />
          <div>
            <b>Źle wycenieni klienci ({bad.length}):</b>{' '}
            {bad.map(c => `${c.name} (${zl(c.effective_rate)}/h)`).join(', ')}. Stawka poniżej{' '}
            {zl(report.min_hourly_rate)}/h albo przychód nie pokrywa kosztu pracy – warto podnieść cenę albo ograniczyć
            zakres.
          </div>
        </div>
      )}

      <Card>
        <CardHeader className="flex flex-col gap-2 pb-2 sm:flex-row sm:items-center sm:justify-between">
          <CardTitle className="flex items-center gap-2 text-base">
            Rentowność klientów – {monthLabelLower(month)}
            <InfoTip>
              Marża = przychód − koszt pracy. Przychód to kwota netto faktur wystawionych klientowi przez Twoje biuro za
              ten miesiąc, razem z korektami; faktura za kilka miesięcy dzieli się po równo. Gdy takiej faktury jeszcze
              nie ma, liczymy z opłaty miesięcznej i piszemy o tym pod marżą. Stawka efektywna = przychód ÷ godziny
              pracy biura przy kliencie. Koszt pracy = godziny każdej osoby × jej koszt godziny (zakładka „Pracownicy”).
              „Źle wyceniony”: stawka poniżej progu albo strata; „Na granicy”: stawka do{' '}
              {Math.round((WARN_FACTOR - 1) * 100)}% powyżej progu. „Brak kosztu godziny”: ktoś z pracujących przy
              kliencie nie ma wpisanego kosztu, więc wyniku jeszcze nie znamy. Godziny = czas liczony automatycznie w
              panelu klienta + spotkania, telefony i praca poza programem wpisane przez osoby biura. Własna firma biura
              nie jest liczona.
            </InfoTip>
          </CardTitle>
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <span className="text-muted-foreground">Próg stawki (грн/год)</span>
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
                <th className="p-2 text-right font-medium">Zafakturowano</th>
                <th className="p-2 text-right font-medium">Stawka efektywna</th>
                <th className="p-2 text-right font-medium">Koszt pracy</th>
                <th className="p-2 text-right font-medium">Marża</th>
                <th className="p-2 font-medium">Ocena</th>
              </tr>
            </thead>
            <tbody>
              {report.clients.map(c => (
                <tr
                  key={c.company_id}
                  className={`border-b align-top last:border-0 ${c.status === 'bad' ? 'bg-red-50/70 dark:bg-red-950/30' : ''}`}
                >
                  <td className="p-2">
                    <div className="font-medium">{c.name}</div>
                    {c.by_user.length > 0 && (
                      <div className="text-xs text-muted-foreground">
                        {c.by_user.map(b => `${personName(b.user_id)} ${formatMinutes(b.minutes)}`).join(' · ')}
                      </div>
                    )}
                    {c.extra_minutes > 0 && (
                      <div className="text-xs text-muted-foreground">
                        w programie {formatMinutes(c.auto_minutes)} · spotkania i poza programem{' '}
                        {formatMinutes(c.extra_minutes)}
                      </div>
                    )}
                  </td>
                  <td className="p-2 text-right whitespace-nowrap">
                    {c.minutes ? formatMinutes(c.minutes) : '—'}
                    {report.can_approve && (c.auto_minutes > 0 || c.approved_minutes !== null) && (
                      <button
                        type="button"
                        className="block w-full text-right text-xs font-medium text-primary hover:underline"
                        title="Czas z licznika trafia na fakturę biura dopiero po zatwierdzeniu"
                        onClick={() => setApproving(c)}
                      >
                        {c.approved_minutes === null
                          ? 'Zatwierdź do faktury'
                          : `do faktury: ${formatMinutes(c.approved_minutes)}`}
                      </button>
                    )}
                  </td>
                  <td className="p-2 text-right">
                    <MoneyInput
                      value={c.fee}
                      onSave={v => saveFee(c, v)}
                      placeholder="грн / mies."
                      className="ml-auto h-8 w-28 text-right"
                    />
                  </td>
                  <td className="p-2 text-right whitespace-nowrap">
                    {zl(c.invoiced, c.invoiced !== null && !Number.isInteger(c.invoiced) ? 2 : 0)}
                    {c.invoices.length > 0 && (
                      <div className="text-xs text-muted-foreground">
                        {c.invoices.map(i => i.number ?? '—').join(', ')}
                      </div>
                    )}
                  </td>
                  <td
                    className={`p-2 text-right whitespace-nowrap font-medium ${c.status === 'bad' ? 'text-red-700 dark:text-red-300' : ''}`}
                  >
                    {c.effective_rate == null ? '—' : `${zl(c.effective_rate)}/h`}
                  </td>
                  <td className="p-2 text-right whitespace-nowrap">
                    {zl(c.labor_cost)}
                    {c.minutes_without_rate > 0 && (
                      <div
                        className="text-xs text-amber-700 dark:text-amber-300"
                        title="Część czasu bez kosztu godziny – uzupełnij w zakładce Pracownicy"
                      >
                        bez stawki: {formatMinutes(c.minutes_without_rate)}
                      </div>
                    )}
                  </td>
                  <td
                    className={`p-2 text-right whitespace-nowrap ${c.margin != null && c.margin < 0 ? 'text-red-700 dark:text-red-300' : ''}`}
                  >
                    {zl(c.margin)}
                    {c.margin_pct != null && (
                      <div className="text-xs text-muted-foreground">
                        {c.margin_pct.toLocaleString(APP_LOCALE, { maximumFractionDigits: 0 })}%
                      </div>
                    )}
                    {c.margin != null && c.revenue_source === 'fee' && (
                      <div className="text-xs text-muted-foreground">z opłaty, bez faktury</div>
                    )}
                  </td>
                  <td className="p-2">
                    <span
                      className={`inline-block rounded px-2 py-0.5 text-xs font-medium whitespace-nowrap ${STATUS[c.status].cls}`}
                    >
                      {STATUS[c.status].label}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </CardContent>
      </Card>
      {approving && (
        <TimeApprovalDialog
          officeId={officeId}
          client={{ id: approving.company_id, name: approving.name }}
          month={month}
          onClose={() => setApproving(null)}
          onSaved={loadReport}
        />
      )}
    </div>
  )

  const staff = !report ? (
    loading
  ) : (
    <Card>
      <CardHeader className="flex flex-col gap-2 pb-2 sm:flex-row sm:items-center sm:justify-between">
        <CardTitle className="flex items-center gap-2 text-base">
          Czas pracy pracowników – {monthLabelLower(month)}
          <InfoTip>
            Suma czasu każdej osoby biura przy klientach: liczony automatycznie w programie plus jej spotkania i wpisy.
            „Koszt godziny” (np. pensja z narzutami ÷ godziny pracy w miesiącu) służy do liczenia kosztu pracy i marży
            klientów; widzi go tylko właściciel biura.
          </InfoTip>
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
              <th className="p-2 text-right font-medium">Koszt godziny (грн)</th>
              <th className="p-2 text-right font-medium">Koszt razem</th>
            </tr>
          </thead>
          <tbody>
            {report.staff.map(s => {
              return (
                <tr key={s.user_id} className="border-b last:border-0">
                  <td className="p-2 font-medium">{s.name}</td>
                  <td className="p-2 text-right whitespace-nowrap">{formatMinutes(s.minutes)}</td>
                  <td className="p-2 text-right">{s.clients}</td>
                  <td className="p-2 text-right">{s.days}</td>
                  <td className="p-2 text-right">
                    <MoneyInput
                      value={s.hourly_cost}
                      onSave={v => saveRate(s.user_id, v)}
                      placeholder="грн/год"
                      className="ml-auto h-8 w-24 text-right"
                    />
                  </td>
                  <td className="p-2 text-right whitespace-nowrap">{s.hourly_cost == null ? '—' : zl(s.cost)}</td>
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
            Czas pracy przy każdym kliencie liczy się sam po przełączeniu na jego firmę (staje po 5 minutach bez ruchu),
            a spotkania i telefony dopisuje się ręcznie. Zakładka „Liczniki dokumentów” pokazuje, ile faktur, zapisów,
            pracowników i deklaracji miał każdy klient w miesiącu. Właściciel biura widzi też rentowność klientów
            (godziny, opłata, stawka godzinowa, koszt pracy, marża) i rozliczenie czasu pracowników. Pracownik biura
            widzi tylko swój czas.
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

      <OfficeCompanyBar
        state={officeState}
        hint="не рахується клієнтом у робочому часі, рентабельності й лічильниках."
      />

      <Tabs value={tab} onValueChange={setTab}>
        <TabsList className="flex h-auto flex-wrap justify-start">
          <TabsTrigger value="mine">Mój czas</TabsTrigger>
          <TabsTrigger value="counters">Liczniki dokumentów</TabsTrigger>
          {mine?.can_report && <TabsTrigger value="profit">Rentowność klientów</TabsTrigger>}
          {mine?.can_report && <TabsTrigger value="staff">Pracownicy</TabsTrigger>}
        </TabsList>
        {mine && !mine.can_report && (
          <p className="mt-2 text-xs text-muted-foreground">
            Рентабельність клієнтів і час працівників бачить власник або адміністратор бюро. Працівник бюро бачить свій
            час і лічильники документів.
          </p>
        )}
        <TabsContent value="mine" className="mt-4">
          {myTime}
        </TabsContent>
        <TabsContent value="counters" className="mt-4">
          {tab === 'counters' && officeReady && <DocumentCounters month={month} officeId={officeId} />}
        </TabsContent>
        {mine?.can_report && (
          <TabsContent value="profit" className="mt-4">
            {profit}
          </TabsContent>
        )}
        {mine?.can_report && (
          <TabsContent value="staff" className="mt-4">
            {staff}
          </TabsContent>
        )}
      </Tabs>
    </div>
  )
}

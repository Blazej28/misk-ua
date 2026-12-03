'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import { AlertTriangle, CheckCircle2, FileCode2, FileUp, HardHat, Loader2, Search, Shield, Trash2, UserPlus } from 'lucide-react'
import { toast } from 'sonner'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { api } from '@/components/invoicing/api'
import { currentMonth, monthLabelLower, recentMonths, shiftMonth } from '@/lib/months'
import { fmtAmount } from '@/lib/personal/format'
import { PEL_LABEL, ZUS_STATE_LABEL, balanceSummary, type PelStatus, type ZusMonthState } from '@/lib/zus/status'
import { TITLE_CODES } from '@/lib/zus/kedu'
import { NFZ_BRANCHES } from '@/lib/zus/registration'
import { Checkbox } from '@/components/ui/checkbox'

interface Balance {
  id: string
  as_of: string
  arrears: number
  overpayment: number
  source: 'manual' | 'file'
  file_name: string | null
  note: string | null
}
interface Row {
  id: string
  name: string
  nip: string | null
  tax_form: string
  due_day: 15 | 20
  due_date: string
  amount: number
  paid: number
  declared_at: string | null
  kedu_generated_at: string | null
  kedu_possible: boolean
  state: ZusMonthState
  pel_status: PelStatus | null
  pel_person: string | null
  pel_date: string | null
  balance: Balance | null
  registrations_pending?: number
}
type Filter = 'all' | 'arrears' | 'to_declare' | 'overdue' | 'no_pel' | 'registrations'

const STATE_CLS: Record<ZusMonthState, string> = {
  none: 'bg-muted text-muted-foreground',
  to_declare: 'bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-200',
  to_client: 'bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-200',
  waiting: 'bg-sky-100 text-sky-800 dark:bg-sky-500/20 dark:text-sky-200',
  client_paid: 'bg-teal-100 text-teal-800 dark:bg-teal-500/20 dark:text-teal-200',
  overdue: 'bg-red-100 text-red-800 dark:bg-red-500/20 dark:text-red-200',
  paid: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-200',
}
const PEL_NONE = '__none__'
const fmtDate = (d: string | null) => (d ? `${d.slice(8, 10)}.${d.slice(5, 7)}.${d.slice(0, 4)}` : '')

export default function ZusClientsPage() {
  const [month, setMonth] = useState(() => shiftMonth(currentMonth(), -1))
  const [rows, setRows] = useState<Row[] | null>(null)
  const [today, setToday] = useState(() => new Date().toISOString().slice(0, 10))
  const [q, setQ] = useState('')
  const [filter, setFilter] = useState<Filter>('all')
  const [busy, setBusy] = useState<string | null>(null)
  const [balanceFor, setBalanceFor] = useState<Row | null>(null)
  const [pelFor, setPelFor] = useState<Row | null>(null)
  const [keduFor, setKeduFor] = useState<Row | null>(null)
  const [regFor, setRegFor] = useState<Row | null>(null)
  const [iwaFor, setIwaFor] = useState<Row | null>(null)
  const months = useMemo(() => recentMonths(15, currentMonth()), [])

  const load = useCallback(async () => {
    try {
      const r = await api<{ companies: Row[]; today: string }>(`/api/office/zus?month=${month}`)
      setRows(r.companies)
      setToday(r.today)
    } catch (e) {
      toast.error((e as Error).message)
      setRows([])
    }
  }, [month])

  useEffect(() => {
    load()
  }, [load])

  const all = rows ?? []
  const hasArrears = (r: Row) => balanceSummary(r.balance, today).kind === 'arrears'
  const counts = {
    arrears: all.filter(hasArrears).length,
    arrearsSum: all.filter(hasArrears).reduce((a, r) => a + (r.balance?.arrears ?? 0), 0),
    to_declare: all.filter(r => r.state === 'to_declare').length,
    overdue: all.filter(r => r.state === 'overdue').length,
    no_pel: all.filter(r => r.pel_status !== 'yes').length,
    registrations: all.reduce((a, r) => a + (r.registrations_pending ?? 0), 0),
  }
  const visible = all.filter(r => {
    const s = q.trim().toLowerCase()
    if (s && !r.name.toLowerCase().includes(s) && !(r.nip ?? '').includes(s)) return false
    if (filter === 'arrears') return hasArrears(r)
    if (filter === 'to_declare') return r.state === 'to_declare'
    if (filter === 'overdue') return r.state === 'overdue'
    if (filter === 'no_pel') return r.pel_status !== 'yes'
    if (filter === 'registrations') return (r.registrations_pending ?? 0) > 0
    return true
  })

  const post = async (key: string, body: Record<string, unknown>) => {
    setBusy(key)
    try {
      await api('/api/office/zus', { method: 'POST', body: JSON.stringify(body) })
      await load()
      return true
    } catch (e) {
      toast.error((e as Error).message)
      return false
    } finally {
      setBusy(null)
    }
  }

  const tiles: { id: Filter; label: string; value: string; hint: string; warn: boolean }[] = [
    { id: 'arrears', label: 'Zaległości w ZUS', value: String(counts.arrears), hint: counts.arrears ? `razem ${fmtAmount(counts.arrearsSum)} zł` : 'wg ostatnich odczytów z eZUS', warn: counts.arrears > 0 },
    { id: 'to_declare', label: 'DRA do wysłania', value: String(counts.to_declare), hint: `za ${monthLabelLower(month)}`, warn: counts.to_declare > 0 },
    { id: 'overdue', label: 'Po terminie', value: String(counts.overdue), hint: 'składki niezapłacone', warn: counts.overdue > 0 },
    { id: 'registrations', label: 'Zgłoszenia ZUA / ZWUA', value: String(counts.registrations), hint: 'do wysłania – termin 7 dni', warn: counts.registrations > 0 },
    { id: 'no_pel', label: 'Bez pełnomocnictwa PEL', value: String(counts.no_pel), hint: 'bez PEL nie widzisz konta klienta w eZUS', warn: false },
  ]

  return (
    <div className="mx-auto max-w-6xl space-y-4 p-4 md:p-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-semibold">
            <Shield className="h-6 w-6" /> ZUS klientów
          </h1>
          <p className="text-sm text-muted-foreground">
            Deklaracje, zapłata i zaległości w ZUS wszystkich klientów. Saldo pochodzi z wgranego wydruku „Stan rozliczeń” z eZUS – ZUS nie udostępnia go programom automatycznie.
          </p>
        </div>
        <Select value={month} onValueChange={setMonth}>
          <SelectTrigger className="w-48" aria-label="Okres">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {months.map(m => (
              <SelectItem key={m.value} value={m.value}>
                {m.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
        {tiles.map(t => (
          <button
            key={t.id}
            type="button"
            aria-pressed={filter === t.id}
            onClick={() => setFilter(f => (f === t.id ? 'all' : t.id))}
            className={`rounded-lg border p-3 text-left transition hover:bg-muted ${filter === t.id ? 'border-primary ring-1 ring-primary' : ''}`}
          >
            <div className="text-xs text-muted-foreground">{t.label}</div>
            <div className={`text-2xl font-semibold ${t.warn ? 'text-red-600 dark:text-red-400' : ''}`}>{rows ? t.value : '…'}</div>
            <div className="truncate text-xs text-muted-foreground">{t.hint}</div>
          </button>
        ))}
      </div>

      <div className="relative max-w-sm">
        <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
        <Input value={q} onChange={e => setQ(e.target.value)} placeholder="Szukaj klienta lub NIP" className="pl-8" />
      </div>

      {!rows ? (
        <div className="flex justify-center py-10">
          <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
        </div>
      ) : !visible.length ? (
        <Card>
          <CardContent className="py-8 text-center text-sm text-muted-foreground">Brak klientów dla tego widoku.</CardContent>
        </Card>
      ) : (
        <div className="space-y-2">
          {visible.map(r => {
            const bal = balanceSummary(r.balance, today)
            return (
              <Card key={r.id}>
                <CardContent className="grid gap-3 p-3 md:grid-cols-[minmax(0,1.6fr)_minmax(0,1.2fr)_minmax(0,1.3fr)_minmax(0,1fr)] md:items-center">
                  <div className="min-w-0">
                    <Link href={`/companies/${r.id}`} className="block truncate font-medium hover:underline">
                      {r.name}
                    </Link>
                    <div className="truncate text-xs text-muted-foreground">
                      {r.nip ? `NIP ${r.nip} · ` : ''}
                      {r.tax_form} · termin do {r.due_day}. ({fmtDate(r.due_date)})
                    </div>
                  </div>

                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className={`rounded px-2 py-0.5 text-xs font-medium ${STATE_CLS[r.state]}`}>{ZUS_STATE_LABEL[r.state]}</span>
                      {r.amount > 0 && <span className="text-sm tabular-nums">{fmtAmount(r.amount)} zł</span>}
                    </div>
                    <Button
                      size="sm"
                      variant={r.declared_at ? 'ghost' : 'outline'}
                      className="h-7 px-2 text-xs"
                      disabled={busy === `d|${r.id}`}
                      onClick={() => post(`d|${r.id}`, { action: 'declared', company_id: r.id, month, value: !r.declared_at })}
                    >
                      {r.declared_at ? (
                        <>
                          <CheckCircle2 className="mr-1 h-3.5 w-3.5 text-emerald-600" /> DRA wysłana {fmtDate(r.declared_at.slice(0, 10))}
                        </>
                      ) : (
                        'Oznacz DRA jako wysłaną'
                      )}
                    </Button>
                    {r.kedu_possible && (
                      <Button size="sm" variant="ghost" className="h-7 px-2 text-xs" onClick={() => setKeduFor(r)}>
                        <FileCode2 className="mr-1 h-3.5 w-3.5" /> Plik KEDU (DRA)
                        {r.kedu_generated_at && <span className="ml-1 text-muted-foreground">· pobrany {fmtDate(r.kedu_generated_at.slice(0, 10))}</span>}
                      </Button>
                    )}
                    <Button size="sm" variant="ghost" className="h-7 px-2 text-xs" onClick={() => setRegFor(r)}>
                      <UserPlus className="mr-1 h-3.5 w-3.5" /> Zgłoszenia ZUA / ZWUA
                      {!!r.registrations_pending && <span className="ml-1 rounded bg-amber-100 px-1 text-amber-900 dark:bg-amber-500/20 dark:text-amber-100">{r.registrations_pending} do wysłania</span>}
                    </Button>
                    <Button size="sm" variant="ghost" className="h-7 px-2 text-xs" onClick={() => setIwaFor(r)}>
                      <HardHat className="mr-1 h-3.5 w-3.5" /> ZUS IWA (roczna)
                    </Button>
                  </div>

                  <div className="space-y-1">
                    <div className="text-sm">
                      {bal.kind === 'none' ? (
                        <span className="text-muted-foreground">Saldo w ZUS: brak odczytu</span>
                      ) : bal.kind === 'arrears' ? (
                        <span className="inline-flex items-center gap-1 font-medium text-red-600 dark:text-red-400">
                          <AlertTriangle className="h-4 w-4" /> Zaległość {fmtAmount(bal.amount)} zł
                        </span>
                      ) : bal.kind === 'overpayment' ? (
                        <span className="text-emerald-700 dark:text-emerald-400">Nadpłata {fmtAmount(bal.amount)} zł</span>
                      ) : (
                        <span className="text-emerald-700 dark:text-emerald-400">Bez zaległości</span>
                      )}
                      {r.balance && (
                        <span className={`ml-1 text-xs ${bal.stale ? 'text-amber-700 dark:text-amber-300' : 'text-muted-foreground'}`}>
                          na {fmtDate(r.balance.as_of)}
                          {bal.stale ? ' – odśwież' : ''}
                        </span>
                      )}
                    </div>
                    <Button size="sm" variant="outline" className="h-7 px-2 text-xs" onClick={() => setBalanceFor(r)}>
                      <FileUp className="mr-1 h-3.5 w-3.5" /> Wgraj stan rozliczeń
                    </Button>
                  </div>

                  <div>
                    <button type="button" onClick={() => setPelFor(r)} className="text-left text-sm hover:underline">
                      <span className={r.pel_status === 'yes' ? 'text-emerald-700 dark:text-emerald-400' : r.pel_status === 'pending' ? 'text-amber-700 dark:text-amber-300' : 'text-muted-foreground'}>
                        {r.pel_status ? PEL_LABEL[r.pel_status] : 'PEL: nie ustawiono'}
                      </span>
                      {r.pel_person && <span className="block truncate text-xs text-muted-foreground">{r.pel_person}</span>}
                    </button>
                  </div>
                </CardContent>
              </Card>
            )
          })}
        </div>
      )}

      <p className="text-xs text-muted-foreground">
        Kwoty i zapłata pochodzą z „Składki i podatki klientów” i z wyciągów bankowych. Termin: do 15. dla spółek z o.o. i akcyjnych, do 20. dla pozostałych.
      </p>

      {balanceFor && <BalanceDialog row={balanceFor} onClose={() => setBalanceFor(null)} onSaved={load} today={today} />}
      {keduFor && <KeduDialog row={keduFor} month={month} onClose={() => setKeduFor(null)} onDone={load} />}
      {regFor && <RegistrationsDialog row={regFor} month={month} onClose={() => { setRegFor(null); load() }} />}
      {iwaFor && <IwaDialog row={iwaFor} onClose={() => setIwaFor(null)} />}
      {pelFor && (
        <PelDialog
          row={pelFor}
          onClose={() => setPelFor(null)}
          onSave={async v => {
            if (await post(`p|${pelFor.id}`, { action: 'pel', company_id: pelFor.id, ...v })) setPelFor(null)
          }}
        />
      )}
    </div>
  )
}

function BalanceDialog({ row, onClose, onSaved, today }: { row: Row; onClose: () => void; onSaved: () => Promise<void>; today: string }) {
  const fileRef = useRef<HTMLInputElement>(null)
  const [reading, setReading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [asOf, setAsOf] = useState(today)
  const [arrears, setArrears] = useState('')
  const [overpayment, setOverpayment] = useState('')
  const [note, setNote] = useState('')
  const [fileName, setFileName] = useState<string | null>(null)
  const [warn, setWarn] = useState<string | null>(null)

  const readFile = async (file: File) => {
    setReading(true)
    setWarn(null)
    try {
      const fd = new FormData()
      fd.append('company_id', row.id)
      fd.append('file', file)
      const res = await fetch('/api/office/zus/read', { method: 'POST', body: fd })
      const j = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(j.error || `Błąd ${res.status}`)
      setFileName(file.name)
      if (j.as_of) setAsOf(j.as_of)
      setArrears(j.arrears != null ? String(j.arrears).replace('.', ',') : '')
      setOverpayment(j.overpayment != null ? String(j.overpayment).replace('.', ',') : '')
      setNote(j.note ?? '')
      if (j.nip && row.nip && j.nip !== row.nip.replace(/\D/g, '')) setWarn(`Na dokumencie jest NIP ${j.nip}, a klient ma NIP ${row.nip}. Sprawdź, czy to właściwy klient.`)
      toast.success('Odczytano dokument – sprawdź kwoty i zapisz')
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setReading(false)
    }
  }

  const save = async () => {
    setSaving(true)
    try {
      await api('/api/office/zus', {
        method: 'POST',
        body: JSON.stringify({ action: 'balance', company_id: row.id, as_of: asOf, arrears, overpayment, note, source: fileName ? 'file' : 'manual', file_name: fileName }),
      })
      await onSaved()
      onClose()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setSaving(false)
    }
  }

  const remove = async () => {
    if (!row.balance) return
    try {
      await api('/api/office/zus', { method: 'POST', body: JSON.stringify({ action: 'balance_delete', company_id: row.id, id: row.balance.id }) })
      await onSaved()
      onClose()
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  return (
    <Dialog open onOpenChange={o => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Saldo w ZUS – {row.name}</DialogTitle>
          <DialogDescription>
            W eZUS (rola Płatnik lub pełnomocnik) pobierz „Stan rozliczeń” albo zaświadczenie o niezaleganiu i wgraj plik – AI odczyta kwoty. Plik nie jest zapisywany.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <input
            ref={fileRef}
            type="file"
            accept="application/pdf,image/jpeg,image/png,image/webp"
            className="hidden"
            onChange={e => {
              const f = e.target.files?.[0]
              if (f) readFile(f)
              e.target.value = ''
            }}
          />
          <Button variant="outline" className="w-full" disabled={reading} onClick={() => fileRef.current?.click()}>
            {reading ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <FileUp className="mr-2 h-4 w-4" />}
            {reading ? 'Odczytuję…' : fileName ? `Odczytano: ${fileName}` : 'Wybierz PDF lub zdjęcie z eZUS'}
          </Button>
          {warn && <p className="rounded bg-amber-100 p-2 text-xs text-amber-900 dark:bg-amber-500/20 dark:text-amber-100">{warn}</p>}
          <div className="grid grid-cols-3 gap-2">
            <div className="space-y-1">
              <Label htmlFor="zus-asof">Stan na dzień</Label>
              <Input id="zus-asof" type="date" value={asOf} onChange={e => setAsOf(e.target.value)} />
            </div>
            <div className="space-y-1">
              <Label htmlFor="zus-arrears">Zaległość (zł)</Label>
              <Input id="zus-arrears" inputMode="decimal" value={arrears} onChange={e => setArrears(e.target.value)} placeholder="0,00" />
            </div>
            <div className="space-y-1">
              <Label htmlFor="zus-over">Nadpłata (zł)</Label>
              <Input id="zus-over" inputMode="decimal" value={overpayment} onChange={e => setOverpayment(e.target.value)} placeholder="0,00" />
            </div>
          </div>
          <div className="space-y-1">
            <Label htmlFor="zus-note">Uwagi</Label>
            <Input id="zus-note" value={note} onChange={e => setNote(e.target.value)} placeholder="np. zaległość na FUS za październik" />
          </div>
          {row.balance && (
            <p className="text-xs text-muted-foreground">
              Ostatni odczyt: {fmtDate(row.balance.as_of)}, zaległość {fmtAmount(row.balance.arrears)} zł, nadpłata {fmtAmount(row.balance.overpayment)} zł
              {row.balance.note ? ` – ${row.balance.note}` : ''}.
            </p>
          )}
        </div>
        <DialogFooter className="gap-2 sm:justify-between">
          {row.balance ? (
            <Button variant="ghost" size="sm" onClick={remove}>
              <Trash2 className="mr-1 h-4 w-4" /> Usuń ostatni odczyt
            </Button>
          ) : (
            <span />
          )}
          <Button onClick={save} disabled={saving || reading || !asOf}>
            {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />} Zapisz saldo
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function PelDialog({ row, onClose, onSave }: { row: Row; onClose: () => void; onSave: (v: { pel_status: PelStatus | null; pel_person: string; pel_date: string | null }) => Promise<void> }) {
  const [status, setStatus] = useState<string>(row.pel_status ?? PEL_NONE)
  const [person, setPerson] = useState(row.pel_person ?? '')
  const [date, setDate] = useState(row.pel_date ?? '')
  return (
    <Dialog open onOpenChange={o => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Pełnomocnictwo PEL – {row.name}</DialogTitle>
          <DialogDescription>
            PEL daje osobie z biura dostęp do konta klienta w eZUS (stan rozliczeń, ePłatnik, e-ZLA). Klient składa je w eZUS, pocztą albo w placówce ZUS; pełnomocnikiem jest konkretna osoba.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1">
            <Label>Stan</Label>
            <Select value={status} onValueChange={setStatus}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={PEL_NONE}>Nie ustawiono</SelectItem>
                {(Object.keys(PEL_LABEL) as PelStatus[]).map(k => (
                  <SelectItem key={k} value={k}>
                    {PEL_LABEL[k]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1">
            <Label htmlFor="pel-person">Pełnomocnik (osoba z biura)</Label>
            <Input id="pel-person" value={person} onChange={e => setPerson(e.target.value)} placeholder="Imię i nazwisko" />
          </div>
          <div className="space-y-1">
            <Label htmlFor="pel-date">Data złożenia</Label>
            <Input id="pel-date" type="date" value={date} onChange={e => setDate(e.target.value)} />
          </div>
        </div>
        <DialogFooter>
          <Button onClick={() => onSave({ pel_status: status === PEL_NONE ? null : (status as PelStatus), pel_person: person, pel_date: date || null })}>Zapisz</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

interface KeduPreview {
  mode: 'self' | 'employer'
  is_jdg: boolean
  input: {
    titleCode: string
    socialBase: number
    emerytalna: number
    rentowa: number
    chorobowa: number
    wypadkowa: number
    fp: number
    accidentRatePct: number
    dueDay: number
    health: { form: string; income: number; base: number; amount: number }
  } | null
  totals: { social: number; health: number; fp: number; toPay: number } | null
  employer: {
    dueDay: number
    accidentRatePct: number
    titleCode: string | null
    totals: { persons: number; social: number; socialInsured: number; socialPayer: number; health: number; fp: number; fgsp: number; deduct: number; toPay: number }
    rsa: { name: string; code: string; from: string; to: string; days: number | null; amount: number | null }[]
    pays_benefits: boolean
    persons: { name: string; source: string; titleCode: string; base: number; insured: number; payer: number; health: number; funds: number; computed?: string[] }[]
  } | null
  blockers: string[]
  warnings: string[]
  owner_pesel: string | null
  accident_rate: number | null
  obligation: { amount: number; due_date: string | null; sent_at: string | null } | null
}

const HEALTH_FORM: Record<string, string> = { skala: 'skala', liniowy: 'liniowy', ryczalt: 'ryczałt' }

function KeduDialog({ row, month, onClose, onDone }: { row: Row; month: string; onClose: () => void; onDone: () => Promise<void> }) {
  const [data, setData] = useState<KeduPreview | null>(null)
  const [code, setCode] = useState<string | null>(null)
  const [pesel, setPesel] = useState('')
  const [rate, setRate] = useState('')
  const [saving, setSaving] = useState(false)
  const [passing, setPassing] = useState<'draft' | 'send' | null>(null)

  const load = useCallback(
    async (c: string | null) => {
      try {
        const d = await api<KeduPreview>(`/api/office/zus/kedu?company_id=${row.id}&month=${month}${c ? `&title_code=${c}` : ''}`)
        setData(d)
        setCode(d.input?.titleCode ?? d.employer?.titleCode ?? c)
        setPesel(p => p || d.owner_pesel || '')
        setRate(r => r || (d.accident_rate ? String(d.accident_rate).replace('.', ',') : ''))
      } catch (e) {
        toast.error((e as Error).message)
      }
    },
    [row.id, month],
  )
  useEffect(() => {
    load(null)
  }, [load])

  const saveSettings = async () => {
    setSaving(true)
    try {
      await api('/api/office/zus/kedu', { method: 'POST', body: JSON.stringify({ company_id: row.id, owner_pesel: pesel, title_code: code, accident_rate: rate.trim() || null }) })
      toast.success('Zapisano dane do pliku')
      await load(code)
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setSaving(false)
    }
  }

  const setPaysBenefits = async (value: boolean) => {
    try {
      await api('/api/office/zus/kedu', { method: 'POST', body: JSON.stringify({ action: 'pays_benefits', company_id: row.id, value }) })
      await load(code)
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  const passOn = async (send: boolean) => {
    setPassing(send ? 'send' : 'draft')
    try {
      const r = await api<{ amount: number }>('/api/office/zus/kedu', { method: 'POST', body: JSON.stringify({ action: 'obligation', company_id: row.id, month, title_code: code, send }) })
      toast.success(send ? `Kwota ${fmtAmount(r.amount)} zł wysłana klientowi` : `Kwota ${fmtAmount(r.amount)} zł zapisana w „Składki i podatki klientów”`)
      await load(code)
      await onDone()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setPassing(null)
    }
  }

  const i = data?.input
  const t = data?.totals
  const line = (label: string, v: number | undefined) => (
    <div className="flex justify-between gap-3">
      <span className="text-muted-foreground">{label}</span>
      <span className="tabular-nums">{fmtAmount(v ?? 0)} zł</span>
    </div>
  )

  return (
    <Dialog open onOpenChange={o => !o && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Plik KEDU ({data?.mode === 'employer' ? 'DRA i RCA' : 'DRA'}) – {row.name}</DialogTitle>
          <DialogDescription>
            {data?.mode === 'employer'
              ? `Deklaracja DRA i raporty RCA za ${monthLabelLower(month)} (pracownicy i zleceniobiorcy${data.is_jdg ? ' oraz właściciel' : ''})`
              : `Deklaracja DRA właściciela za ${monthLabelLower(month)}`}{' '}
            do importu w ePłatniku (eZUS → Dokumenty → „Import KEDU”) albo w Płatniku. Dokumenty trafią tam jako robocze – sprawdź je, podpisz i wyślij.
          </DialogDescription>
        </DialogHeader>
        {!data ? (
          <div className="flex justify-center py-8">
            <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
          </div>
        ) : (
          <div className="space-y-3 text-sm">
            {data.blockers.length > 0 && (
              <div className="space-y-1 rounded bg-red-50 p-2 text-red-800 dark:bg-red-500/15 dark:text-red-200">
                {data.blockers.map(b => (
                  <p key={b}>{b}</p>
                ))}
              </div>
            )}
            {data.warnings.map(w => (
              <p key={w} className="rounded bg-amber-100 p-2 text-xs text-amber-900 dark:bg-amber-500/20 dark:text-amber-100">
                {w}
              </p>
            ))}
            {i && t && (
              <div className="space-y-1 rounded border p-3">
                {line(`Podstawa składek społecznych (wypadkowa ${String(i.accidentRatePct).replace('.', ',')}%)`, i.socialBase)}
                {line('Emerytalna', i.emerytalna)}
                {line('Rentowa', i.rentowa)}
                {line('Chorobowa', i.chorobowa)}
                {line('Wypadkowa', i.wypadkowa)}
                {line('Fundusz Pracy i FS', i.fp)}
                {line(`Zdrowotna (${HEALTH_FORM[i.health.form] ?? i.health.form}, podstawa ${fmtAmount(i.health.base)} zł)`, i.health.amount)}
                <div className="flex justify-between gap-3 border-t pt-1 font-medium">
                  <span>Do zapłaty (termin do {i.dueDay}.)</span>
                  <span className="tabular-nums">{fmtAmount(t.toPay)} zł</span>
                </div>
                <p className="text-xs text-muted-foreground">Kwoty z ustawień ZUS właściciela i z księgi (KPiR / ewidencji) – zmienisz je w „KPiR i zaliczki PIT” → ustawienia.</p>
                <p className="text-[11px] italic text-muted-foreground/80">
                  Wyliczone przez aplikację: składki od podstawy z ustawień, zdrowotna{' '}
                  {i.health.form === 'ryczalt' ? 'wg progu przychodu od początku roku' : 'od dochodu z poprzedniego miesiąca (minimum, gdy niższa)'}, FP tylko przy podstawie co najmniej minimalnej.
                </p>
              </div>
            )}
            {data.employer && (
              <div className="space-y-2 rounded border p-3">
                <div className="max-h-64 space-y-1 overflow-y-auto">
                  {data.employer.persons.map((p, n) => (
                    <div key={`${p.name}-${p.titleCode}-${n}`} className="flex justify-between gap-3 border-b pb-1 last:border-0">
                      <div className="min-w-0">
                        <p className="truncate">{p.name || '(bez nazwiska)'}</p>
                        <p className="text-xs text-muted-foreground">
                          {p.source} · kod {p.titleCode} · podstawa {fmtAmount(p.base)} zł
                        </p>
                        {!!p.computed?.length && <p className="text-[11px] italic text-muted-foreground/80">wyliczone: {p.computed.join(', ')}</p>}
                      </div>
                      <span className="shrink-0 tabular-nums">{fmtAmount(p.insured + p.payer + p.health + p.funds)} zł</span>
                    </div>
                  ))}
                </div>
                {line('Społeczne – część ubezpieczonych', data.employer.totals.socialInsured)}
                {line(`Społeczne – część płatnika (wypadkowa ${String(data.employer.accidentRatePct).replace('.', ',')}%)`, data.employer.totals.socialPayer)}
                {line('Zdrowotna', data.employer.totals.health)}
                {line('Fundusz Pracy i FS', data.employer.totals.fp)}
                {line('FGŚP', data.employer.totals.fgsp)}
                {data.employer.totals.deduct > 0 && line('Minus zasiłki wypłacone przez płatnika (blok V)', -data.employer.totals.deduct)}
                <div className="flex justify-between gap-3 border-t pt-1 font-medium">
                  <span>
                    Do zapłaty za {data.employer.totals.persons} {data.employer.totals.persons === 1 ? 'osobę' : 'osoby'} (termin do {data.employer.dueDay}.)
                  </span>
                  <span className="tabular-nums">{fmtAmount(data.employer.totals.toPay)} zł</span>
                </div>
                <p className="text-xs text-muted-foreground">Osoby i kwoty z list płac (Kadry → Płace) i rachunków do umów zlecenia wystawionych w tym miesiącu.</p>
                {data.employer.rsa.length > 0 && (
                  <div className="space-y-1 border-t pt-2">
                    <p className="text-xs font-medium">Raport RSA (zwolnienia lekarskie i przerwy z Kadry → Nieobecności)</p>
                    {data.employer.rsa.map((r, n) => (
                      <div key={`${r.name}-${r.from}-${n}`} className="flex justify-between gap-3 text-xs">
                        <span className="min-w-0 truncate">
                          {r.name} · kod {r.code} · {fmtDate(r.from)}–{fmtDate(r.to)}
                          {r.days ? ` · ${r.days} dni` : ''}
                        </span>
                        <span className="shrink-0 tabular-nums">{r.amount ? `${fmtAmount(r.amount)} zł` : '–'}</span>
                      </div>
                    ))}
                  </div>
                )}
                <label className="flex items-center gap-2 text-xs">
                  <Checkbox checked={data.employer.pays_benefits} onCheckedChange={v => setPaysBenefits(v === true)} />
                  Płatnik sam wypłaca zasiłki (ponad 20 osób zgłoszonych do ubezpieczenia chorobowego)
                </label>
                <p className="text-[11px] italic text-muted-foreground/80">
                  Wyliczone przez aplikację: składki od przychodu wg stawek ZUS (część pracownika i płatnika osobno), zdrowotna 9% od przychodu po składkach, FP od podstawy co najmniej minimalnej, bez FP i FGŚP dla kobiet 55+ i mężczyzn 60+ (wiek z PESEL), studenci do 26 lat pominięci. Wynagrodzenie chorobowe tylko w zdrowotnej; zasiłki płacone przez płatnika wykazane w RSA w miesiącu wypłaty, płacone przez ZUS – same okresy.
                </p>
              </div>
            )}
            {(t || data.employer) && data.blockers.length === 0 && (
              <div className="space-y-2 rounded border p-3">
                <p className="text-xs text-muted-foreground">
                  {data.obligation
                    ? `W „Składki i podatki klientów”: ${fmtAmount(data.obligation.amount)} zł${data.obligation.sent_at ? `, wysłane klientowi ${fmtDate(data.obligation.sent_at.slice(0, 10))}` : ' (szkic)'}.`
                    : 'Kwoty ZUS za ten miesiąc nie ma jeszcze w „Składki i podatki klientów”.'}
                </p>
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" variant="outline" disabled={!!passing} onClick={() => passOn(false)}>
                    {passing === 'draft' && <Loader2 className="mr-2 h-4 w-4 animate-spin" />} Zapisz kwotę jako szkic
                  </Button>
                  <Button size="sm" disabled={!!passing} onClick={() => passOn(true)}>
                    {passing === 'send' && <Loader2 className="mr-2 h-4 w-4 animate-spin" />} Zapisz i wyślij klientowi
                  </Button>
                </div>
                <p className="text-[11px] italic text-muted-foreground/80">Kwota do zapłaty z tej deklaracji, termin {data.employer?.dueDay ?? i?.dueDay}. następnego miesiąca. Klient dostaje ją jak inne podatki (powiadomienie, przelew dopasowany z wyciągu).</p>
              </div>
            )}
            <div className="grid gap-2 sm:grid-cols-2">
              {data.is_jdg && (
                <div className="space-y-1">
                  <Label>Kod tytułu ubezpieczenia właściciela</Label>
                  <Select
                    value={code ?? undefined}
                    onValueChange={v => {
                      setCode(v)
                      load(v)
                    }}
                  >
                    <SelectTrigger>
                      <SelectValue placeholder="Wybierz" />
                    </SelectTrigger>
                    <SelectContent>
                      {TITLE_CODES.map(c => (
                        <SelectItem key={c.code} value={c.code}>
                          {c.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              )}
              {data.is_jdg && (
                <div className="space-y-1">
                  <Label htmlFor="kedu-pesel">PESEL właściciela</Label>
                  <Input id="kedu-pesel" inputMode="numeric" maxLength={11} value={pesel} onChange={e => setPesel(e.target.value.replace(/\D/g, ''))} />
                </div>
              )}
              <div className="space-y-1">
                <Label htmlFor="kedu-rate">Stopa wypadkowa, %</Label>
                <Input id="kedu-rate" inputMode="decimal" placeholder="1,67" value={rate} onChange={e => setRate(e.target.value.replace(/[^\d,.]/g, ''))} />
              </div>
            </div>
            <Button variant="outline" size="sm" onClick={saveSettings} disabled={saving}>
              {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />} Zapamiętaj dane dla tego klienta
            </Button>
          </div>
        )}
        <DialogFooter>
          <Button
            disabled={!data || data.blockers.length > 0}
            onClick={async () => {
              window.location.href = `/api/office/zus/kedu?company_id=${row.id}&month=${month}&download=1${code ? `&title_code=${code}` : ''}`
              setTimeout(() => onDone(), 1500)
            }}
          >
            <FileCode2 className="mr-2 h-4 w-4" /> Pobierz plik KEDU
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

interface RegItem {
  key: string
  kind: 'zua' | 'zwua' | 'zza'
  date: string
  deadline: string
  name: string
  title_code: string
  source: string
  errors: string[]
  generated_at: string | null
}

function RegistrationsDialog({ row, month, onClose }: { row: Row; month: string; onClose: () => void }) {
  const [data, setData] = useState<{ items: RegItem[]; nfz_code: string | null; warnings: string[] } | null>(null)
  const [nfz, setNfz] = useState<string | null>(null)
  const [picked, setPicked] = useState<Set<string>>(new Set())

  const load = useCallback(async () => {
    try {
      const d = await api<{ items: RegItem[]; nfz_code: string | null; warnings: string[] }>(`/api/office/zus/zgloszenia?company_id=${row.id}&month=${month}`)
      setData(d)
      setNfz(n => n ?? d.nfz_code)
      // domyślnie zaznaczone: jeszcze nie pobrane i bez błędów
      setPicked(new Set(d.items.filter(i => !i.generated_at && !i.errors.length).map(i => i.key)))
    } catch (e) {
      toast.error((e as Error).message)
    }
  }, [row.id, month])
  useEffect(() => {
    load()
  }, [load])

  const chosen = data?.items.filter(i => picked.has(i.key)) ?? []
  const needNfz = chosen.some(i => i.kind === 'zua' || i.kind === 'zza')
  const blocked = !chosen.length || chosen.some(i => i.errors.length > 0) || (needNfz && !nfz)

  const download = async () => {
    if (nfz && nfz !== data?.nfz_code) {
      await api('/api/office/zus/zgloszenia', { method: 'POST', body: JSON.stringify({ company_id: row.id, nfz_code: nfz }) }).catch(() => undefined)
    }
    window.location.href = `/api/office/zus/zgloszenia?company_id=${row.id}&month=${month}&download=1&keys=${encodeURIComponent(chosen.map(i => i.key).join(','))}${nfz ? `&nfz=${nfz}` : ''}`
    setTimeout(() => load(), 1500)
  }

  return (
    <Dialog open onOpenChange={o => !o && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Zgłoszenia ZUA / ZWUA – {row.name}</DialogTitle>
          <DialogDescription>
            Osoby, którym w {monthLabelLower(month)} zaczęła się (ZUA) albo skończyła (ZWUA) umowa o pracę lub zlecenie – z Kadr. Plik KEDU zaimportujesz w ePłatniku (eZUS → Dokumenty → „Import KEDU”). Termin: 7 dni.
          </DialogDescription>
        </DialogHeader>
        {!data ? (
          <div className="flex justify-center py-8">
            <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
          </div>
        ) : !data.items.length ? (
          <p className="py-4 text-sm text-muted-foreground">W tym miesiącu nikomu nie zaczęła się ani nie skończyła umowa. Daty umów uzupełnisz w Kadrach.</p>
        ) : (
          <div className="space-y-3 text-sm">
            <div className="space-y-1">
              {data.items.map(i => (
                <label key={i.key} className="flex items-start gap-2 rounded border p-2">
                  <Checkbox
                    checked={picked.has(i.key)}
                    disabled={i.errors.length > 0}
                    onCheckedChange={v =>
                      setPicked(p => {
                        const n = new Set(p)
                        if (v) n.add(i.key)
                        else n.delete(i.key)
                        return n
                      })
                    }
                  />
                  <div className="min-w-0 flex-1">
                    <p className="font-medium">
                      {i.kind === 'zua' ? 'ZUA – zgłoszenie' : i.kind === 'zza' ? 'ZZA – zgłoszenie do zdrowotnego' : 'ZWUA – wyrejestrowanie'}: {i.name || '(bez nazwiska)'}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {i.source} · kod {i.title_code} · {i.kind === 'zwua' ? 'umowa do' : 'od'} {fmtDate(i.date)} · termin {fmtDate(i.deadline)}
                      {i.generated_at && <> · pobrane {fmtDate(i.generated_at.slice(0, 10))}</>}
                    </p>
                    {i.errors.map(e => (
                      <p key={e} className="text-xs text-red-700 dark:text-red-300">
                        {e}
                      </p>
                    ))}
                  </div>
                </label>
              ))}
            </div>
            <p className="text-[11px] italic text-muted-foreground/80">
              Wyliczone przez aplikację: płeć i data urodzenia z PESEL, adres rozbity na ulicę i numery z Kadr, wyrejestrowanie od dnia po końcu umowy, termin 7 dni; student do 26 lat pominięty.
            </p>
            {data.warnings.map(w => (
              <p key={w} className="rounded bg-amber-100 p-2 text-xs text-amber-900 dark:bg-amber-500/20 dark:text-amber-100">
                {w}
              </p>
            ))}
            {data.items.some(i => i.kind === 'zua' || i.kind === 'zza') && (
              <div className="space-y-1">
                <Label>Oddział NFZ (wg miejsca zamieszkania)</Label>
                <Select value={nfz ?? undefined} onValueChange={setNfz}>
                  <SelectTrigger>
                    <SelectValue placeholder="Wybierz oddział" />
                  </SelectTrigger>
                  <SelectContent>
                    {NFZ_BRANCHES.map(b => (
                      <SelectItem key={b.code} value={b.code}>
                        {b.code} – {b.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}
          </div>
        )}
        <DialogFooter>
          <Button disabled={blocked} onClick={download}>
            <FileCode2 className="mr-2 h-4 w-4" /> Pobierz plik KEDU ({chosen.length})
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

interface IwaPreview {
  year: number
  months: { month: string; count: number; people: string[] }[]
  average: number
  required: boolean
  reason: string
  deadline: string
  pkd: string
  owner_counted: boolean
  warnings: string[]
}

/** domyślny rok IWA: rok sprzed dwóch miesięcy (w grudniu i styczniu – bieżący lub miniony rok rozliczeniowy) */
const iwaDefaultYear = () => Number(shiftMonth(currentMonth(), -2).slice(0, 4))

function IwaDialog({ row, onClose }: { row: Row; onClose: () => void }) {
  const [year, setYear] = useState(iwaDefaultYear)
  const [data, setData] = useState<IwaPreview | null>(null)
  const [average, setAverage] = useState('')
  const [pkd, setPkd] = useState('')
  const [injured, setInjured] = useState('0')
  const [serious, setSerious] = useState('0')
  const [hazardous, setHazardous] = useState('0')
  const [open, setOpen] = useState(false)

  useEffect(() => {
    let live = true
    setData(null)
    api<IwaPreview>(`/api/office/zus/iwa?company_id=${row.id}&year=${year}`)
      .then(d => {
        if (!live) return
        setData(d)
        setAverage(String(d.average))
        setPkd(p => p || d.pkd)
      })
      .catch(e => toast.error((e as Error).message))
    return () => {
      live = false
    }
  }, [row.id, year])

  const pkdOk = /^\d{4}[A-Z]?$/.test(pkd.toUpperCase().replace(/[\s.]/g, ''))
  const n = (v: string) => Math.max(0, Math.round(Number(v.replace(',', '.')) || 0))
  const blocked = !data || !pkdOk || !(n(average) > 0) || n(serious) > n(injured)
  const download = () => {
    const q = new URLSearchParams({ company_id: row.id, year: String(year), download: '1', pkd: pkd.toUpperCase().replace(/[\s.]/g, ''), average: String(n(average)), injured: String(n(injured)), serious: String(n(serious)), hazardous: String(n(hazardous)) })
    window.location.href = `/api/office/zus/iwa?${q}`
  }
  const years = [iwaDefaultYear(), iwaDefaultYear() - 1, iwaDefaultYear() - 2]

  return (
    <Dialog open onOpenChange={o => !o && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>ZUS IWA – {row.name}</DialogTitle>
          <DialogDescription>
            Roczna informacja o danych do ustalenia składki wypadkowej. Składa ją płatnik, który cały rok był zgłoszony w ZUS i zgłaszał do ubezpieczenia wypadkowego przeciętnie co najmniej 10 osób. Plik KEDU zaimportujesz w ePłatniku.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3 text-sm">
          <div className="flex items-center gap-2">
            <Label className="shrink-0">Rok</Label>
            <Select value={String(year)} onValueChange={v => setYear(Number(v))}>
              <SelectTrigger className="w-28">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {years.map(y => (
                  <SelectItem key={y} value={String(y)}>
                    {y}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {data && <span className="text-xs text-muted-foreground">termin: {fmtDate(data.deadline)}</span>}
          </div>
          {!data ? (
            <div className="flex justify-center py-8">
              <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
            </div>
          ) : (
            <>
              <p className={`rounded p-2 text-xs ${data.required ? 'bg-amber-100 text-amber-900 dark:bg-amber-500/20 dark:text-amber-100' : 'bg-muted text-muted-foreground'}`}>{data.reason}</p>
              <div>
                <button type="button" className="text-xs underline" onClick={() => setOpen(o => !o)}>
                  {open ? 'Ukryj' : 'Pokaż'} liczbę ubezpieczonych w miesiącach
                </button>
                {open && (
                  <div className="mt-1 grid grid-cols-3 gap-1 text-xs sm:grid-cols-4">
                    {data.months.map(m => (
                      <div key={m.month} className="rounded border p-1" title={m.people.join(', ')}>
                        <span className="text-muted-foreground">{m.month.slice(5, 7)}.{m.month.slice(0, 4)}:</span> <b>{m.count}</b>
                      </div>
                    ))}
                  </div>
                )}
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <Label>Przeciętna liczba ubezpieczonych</Label>
                  <Input inputMode="numeric" value={average} onChange={e => setAverage(e.target.value)} />
                </div>
                <div className="space-y-1">
                  <Label>PKD przeważającej działalności (REGON)</Label>
                  <Input value={pkd} onChange={e => setPkd(e.target.value)} placeholder="np. 6201Z" aria-invalid={!pkdOk} />
                </div>
                <div className="space-y-1">
                  <Label>Poszkodowani w wypadkach przy pracy</Label>
                  <Input inputMode="numeric" value={injured} onChange={e => setInjured(e.target.value)} />
                </div>
                <div className="space-y-1">
                  <Label>w tym śmiertelnych i ciężkich</Label>
                  <Input inputMode="numeric" value={serious} onChange={e => setSerious(e.target.value)} />
                </div>
                <div className="col-span-2 space-y-1">
                  <Label>Zatrudnieni w warunkach zagrożenia na koniec roku</Label>
                  <Input inputMode="numeric" value={hazardous} onChange={e => setHazardous(e.target.value)} />
                </div>
              </div>
              {n(serious) > n(injured) && <p className="text-xs text-red-700 dark:text-red-300">Ciężkich i śmiertelnych nie może być więcej niż wszystkich poszkodowanych.</p>}
              <p className="text-[11px] italic text-muted-foreground/80">
                Wyliczone przez aplikację: osoby z ubezpieczeniem wypadkowym w każdym miesiącu (każda raz){data.owner_counted ? ', z właścicielem' : ''}, suma podzielona przez 12 i zaokrąglona; termin 31 stycznia, w weekend przesunięty na poniedziałek. Wypadki liczy się wg daty wpisu do rejestru wypadków.
              </p>
              {data.warnings.map(w => (
                <p key={w} className="rounded bg-amber-100 p-2 text-xs text-amber-900 dark:bg-amber-500/20 dark:text-amber-100">
                  {w}
                </p>
              ))}
            </>
          )}
        </div>
        <DialogFooter>
          <Button disabled={blocked} onClick={download}>
            <FileCode2 className="mr-2 h-4 w-4" /> Pobierz plik KEDU (IWA {year})
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

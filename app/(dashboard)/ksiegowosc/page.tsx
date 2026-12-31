'use client'

import { APP_LOCALE } from '@/lib/country'
import { KSEF_ENABLED } from '@/lib/country/ua/pl-only'
import { Fragment, useCallback, useEffect, useMemo, useState } from 'react'
import {
  AlertTriangle,
  BookCopy,
  Brain,
  CheckCheck,
  ChevronDown,
  ChevronRight,
  History,
  Loader2,
  Lock,
  LockOpen,
  Plus,
  Printer,
  RefreshCw,
  Trash2,
  Undo2,
  Wand2,
} from 'lucide-react'
import { toast } from 'sonner'
import { useApp } from '@/lib/context'
import { Button } from '@/components/ui/button'
import { EmptyState } from '@/components/ui/empty-state'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Switch } from '@/components/ui/switch'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import type { GlAccountRow, LedgerLine, TurnoverRow } from '@/lib/gl/ledger'
import { InfoTip } from '@/components/personal/info-tip'
import { KsefDiffPanel } from '@/components/ksiegowosc/ksef-diff-panel'
import { PeriodsPanel } from '@/components/ksiegowosc/periods-panel'
import { RmkPanel } from '@/components/ksiegowosc/rmk-panel'
import { JOURNAL_NAMES } from '@/lib/gl/journals'
import { todayInCountry } from '@/lib/today'

const ACTIONS: Record<string, string> = {
  generate: 'dekretacja automatyczna',
  save_entry: 'dowód PK',
  delete_entry: 'usunięcie z bufora',
  post: 'zaksięgowanie',
  reverse: 'storno',
  close_year: 'zamknięcie roku',
  reopen_year: 'otwarcie roku',
  close_month: 'zamknięcie miesiąca',
  reopen_month: 'otwarcie miesiąca',
  roznice_ksef: 'poprawka z KSeF',
  closing_entry: 'dekret zamknięcia',
  opening_balance: 'bilans otwarcia',
  cofnij: 'cofnij',
  ai_suggest: 'podpowiedź AI',
  learn_rule: 'zapamiętanie konta',
  delete_rule: 'usunięcie zapamiętanego konta',
}

interface Line {
  id?: string
  account_number: string
  side: 'Wn' | 'Ma'
  amount: number | string
  description?: string | null
  counterparty_nip?: string | null
  counterparty_name?: string | null
  settlement_doc?: string | null
}
interface Entry {
  id: string
  entry_no: number | null
  journal: string
  doc_number: string
  doc_date: string
  booking_date: string
  description: string
  counterparty_name: string | null
  status: 'buffer' | 'posted'
  source_key: string | null
  reversal_of?: string | null
  ai_confidence?: number | null
  ai_reason?: string | null
  gl_lines: Line[]
}
interface AuditEvent {
  id: number
  table_name: string
  op: 'INSERT' | 'UPDATE' | 'DELETE'
  actor_name: string
  action: string | null
  old_data: Record<string, unknown> | null
  new_data: Record<string, unknown> | null
  created_at: string
}

const MONTHS = [
  'Styczeń',
  'Luty',
  'Marzec',
  'Kwiecień',
  'Maj',
  'Czerwiec',
  'Lipiec',
  'Sierpień',
  'Wrzesień',
  'Październik',
  'Listopad',
  'Grudzień',
]
const JOURNALS: Record<string, string> = {
  BO: 'Bilans otwarcia',
  SPR: 'Sprzedaż',
  ZAK: 'Zakupy',
  BANK: 'Bank',
  KAS: 'Kasa',
  PLA: 'Płace',
  AM: 'Amortyzacja',
  PK: 'Polecenie księgowania',
  ZAM: 'Zamknięcie roku',
}
const pln = (v: number) =>
  v ? v.toLocaleString(APP_LOCALE, { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : ''
const selectCls = 'h-9 w-full rounded-md border border-input bg-transparent px-3 text-sm shadow-xs'
const today = () => todayInCountry()
const FIELDS: Record<string, string> = {
  status: 'status',
  entry_no: 'poz.',
  account_number: 'konto',
  side: 'strona',
  amount: 'kwota',
  doc_number: 'dowód',
  description: 'opis',
  booking_date: 'data księgowania',
  doc_date: 'data dowodu',
  reopen_reason: 'powód',
  counterparty_name: 'kontrahent',
}
function describeEvent(ev: AuditEvent): string {
  const d = ev.new_data ?? ev.old_data ?? {}
  if (ev.table_name === 'gl_lines') {
    const what =
      `${d.side ?? ''} ${d.account_number ?? ''} ${d.amount != null ? Number(d.amount).toFixed(2) : ''}`.trim()
    return ev.op === 'INSERT'
      ? `Zapis dodany: ${what}`
      : ev.op === 'DELETE'
        ? `Zapis usunięty: ${what}`
        : `Zapis zmieniony: ${Object.keys(ev.new_data ?? {})
            .map(k => `${FIELDS[k] ?? k} ${String(ev.old_data?.[k] ?? '—')} → ${String(ev.new_data?.[k] ?? '—')}`)
            .join(', ')}`
  }
  if (ev.table_name === 'gl_periods') {
    const nd = ev.new_data ?? {}
    const per = String(nd.period ?? ev.old_data?.period ?? '')
    if (nd.status === 'closed') return `Miesiąc ${per} zamknięty`
    if (nd.status === 'open') return `Miesiąc ${per} otwarty ponownie. Powód: ${String(nd.reopen_reason ?? '')}`
  }
  if (ev.op === 'INSERT')
    return ev.table_name === 'gl_entries' ? `Dowód dodany do bufora: ${d.doc_number ?? ''}` : 'Utworzono'
  if (ev.op === 'DELETE') return 'Usunięto'
  const nd = ev.new_data ?? {}
  if (nd.status === 'posted') return `Zaksięgowano, poz. ${nd.entry_no ?? ''}`
  if (nd.status === 'closed') return 'Rok zamknięty'
  if (nd.status === 'open') return `Rok otwarty ponownie. Powód: ${String(nd.reopen_reason ?? '')}`
  return (
    Object.keys(nd)
      .filter(k => !['closed_at', 'closed_by', 'reopened_at', 'reopened_by', 'posted_at', 'posted_by'].includes(k))
      .map(k => `${FIELDS[k] ?? k}: ${String(ev.old_data?.[k] ?? '—')} → ${String(nd[k] ?? '—')}`)
      .join(', ') || 'Zmiana'
  )
}

export default function GeneralLedgerPage() {
  const { activeCompany } = useApp()
  const [year, setYear] = useState(() => new Date().getFullYear())
  const [month, setMonth] = useState(() => new Date().getMonth() + 1)
  const [tab, setTab] = useState('journal')
  const [ready, setReady] = useState(true)
  const [canEdit, setCanEdit] = useState(false)
  const [canReopen, setCanReopen] = useState(false)
  const [reversedBy, setReversedBy] = useState<Record<string, { id: string; doc_number: string; status: string }>>({})
  const [storno, setStorno] = useState<{
    entry: Entry
    booking_date: string
    reason: string
    kind: 'red' | 'black'
  } | null>(null)
  const [reopen, setReopen] = useState<string | null>(null)
  const [history, setHistory] = useState<{ title: string; events: AuditEvent[] | null } | null>(null)
  const [accounts, setAccounts] = useState<GlAccountRow[]>([])
  const [entries, setEntries] = useState<Entry[]>([])
  const [fiscal, setFiscal] = useState<{ status: string } | null>(null)
  const [carry, setCarry] = useState(0)
  const [period, setPeriod] = useState<{ status: string; closed_at?: string | null } | null>(null)
  const [rows, setRows] = useState<TurnoverRow[]>([])
  const [ledger, setLedger] = useState<LedgerLine[]>([])
  const [account, setAccount] = useState('130')
  const [buffer, setBuffer] = useState(false)
  const [analytic, setAnalytic] = useState(false)
  const [statusFilter, setStatusFilter] = useState<'all' | 'buffer' | 'posted'>('all')
  const [open, setOpen] = useState<Record<string, boolean>>({})
  const [sel, setSel] = useState<Record<string, boolean>>({})
  const [lowOnly, setLowOnly] = useState(false)
  const [rules, setRules] = useState<
    { kind: string; match_key: string; match_label: string | null; account_number: string; hits: number }[] | null
  >(null)
  const [loading, setLoading] = useState(false)
  const [busy, setBusy] = useState<string | null>(null)
  const [pk, setPk] = useState<{
    id?: string
    journal: string
    doc_number: string
    doc_date: string
    booking_date: string
    description: string
    lines: Line[]
  } | null>(null)
  const [newAcc, setNewAcc] = useState({ number: '', name: '' })
  const cid = activeCompany?.id

  const get = useCallback(
    async (view: string, extra = '') => {
      const res = await fetch(`/api/ksiegowosc?company_id=${cid}&year=${year}&view=${view}${extra}`, {
        cache: 'no-store',
      })
      const json = await res.json()
      if (!res.ok) throw new Error(json.error || 'Nie udało się wczytać')
      setReady(json.ready)
      setCanEdit(json.canEdit)
      setCanReopen(!!json.canReopen)
      if (json.accounts) setAccounts(json.accounts)
      return json
    },
    [cid, year],
  )

  const load = useCallback(async () => {
    if (!cid) return
    setLoading(true)
    try {
      if (tab === 'journal') {
        const j = await get('journal', `&month=${month}${statusFilter !== 'all' ? `&status=${statusFilter}` : ''}`)
        setEntries(j.entries ?? [])
        setReversedBy(j.reversedBy ?? {})
        setFiscal(j.fiscalYear ?? null)
        setCarry(Number(j.carry) || 0)
        setPeriod(j.period ?? null)
      } else if (tab === 'accounts') await get('accounts')
      else if (tab === 'turnover')
        setRows(
          (
            await get(
              'turnover',
              `&month=${month}&buffer=${buffer ? 1 : 0}&level=${analytic ? 'analytic' : 'synthetic'}`,
            )
          ).rows ?? [],
        )
      else if (tab === 'ledger')
        setLedger((await get('ledger', `&account=${encodeURIComponent(account)}&buffer=${buffer ? 1 : 0}`)).lines ?? [])
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setLoading(false)
    }
  }, [cid, tab, month, statusFilter, buffer, analytic, account, get])
  useEffect(() => {
    load()
  }, [load])

  const post = async (action: string, payload: Record<string, unknown>, ok: (j: Record<string, unknown>) => string) => {
    if (!cid) return false
    setBusy(action)
    try {
      const res = await fetch('/api/ksiegowosc', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ company_id: cid, action, ...payload }),
      })
      const json = await res.json()
      if (!res.ok) throw new Error(json.error || 'Nie udało się')
      toast.success(ok(json))
      await load()
      return true
    } catch (e) {
      toast.error((e as Error).message)
      return false
    } finally {
      setBusy(null)
    }
  }

  const showHistory = async (title: string, extra: string) => {
    setHistory({ title, events: null })
    try {
      const j = await get('history', extra)
      setHistory({ title, events: j.events ?? [] })
    } catch (e) {
      toast.error((e as Error).message)
      setHistory(null)
    }
  }

  const ym = `${year}-${String(month).padStart(2, '0')}`
  const pkBalance = useMemo(() => {
    if (!pk) return 0
    const v = (l: Line) => Number(String(l.amount).replace(',', '.')) || 0
    return (
      Math.round(
        (pk.lines.filter(l => l.side === 'Wn').reduce((s, l) => s + v(l), 0) -
          pk.lines.filter(l => l.side === 'Ma').reduce((s, l) => s + v(l), 0)) *
          100,
      ) / 100
    )
  }, [pk])
  const bufferCount = entries.filter(e => e.status === 'buffer').length
  const selIds = entries.filter(e => e.status === 'buffer' && sel[e.id]).map(e => e.id)
  const lowCount = entries.filter(e => e.status === 'buffer' && e.ai_confidence != null && e.ai_confidence < 70).length
  const shown = lowOnly ? entries.filter(e => e.status === 'buffer' && (e.ai_confidence ?? 100) < 70) : entries
  const confCls = (c: number) =>
    c >= 90
      ? 'border-emerald-500/50 text-emerald-700 dark:text-emerald-400'
      : c >= 70
        ? 'border-amber-500/50 text-amber-700 dark:text-amber-400'
        : 'border-rose-500/50 text-rose-600'
  const showRules = async () => {
    setRules([])
    try {
      setRules((await get('rules')).rules ?? [])
    } catch (e) {
      toast.error((e as Error).message)
      setRules(null)
    }
  }
  const monthClosed = period?.status === 'closed'
  const locked = fiscal?.status === 'closed' || monthClosed
  const monthTurnover =
    Math.round(
      entries
        .filter(e => e.status === 'posted')
        .reduce((s, e) => s + e.gl_lines.filter(l => l.side === 'Wn').reduce((t, l) => t + Number(l.amount), 0), 0) *
        100,
    ) / 100

  if (!activeCompany)
    return <div className="flex h-[50vh] items-center justify-center text-muted-foreground">Wybierz spółkę u góry.</div>

  let running = 0
  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between print:hidden">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight">
            <BookCopy className="h-6 w-6 text-primary" /> Pełna księgowość{' '}
            <InfoTip icon="help" label="Co tu widać?">
              Plan kont, dziennik z dekretacją automatyczną, obroty i salda, księga główna.{' '}
              <a href="/ksiegowosc/rozrachunki" className="text-primary underline">
                Rozrachunki →
              </a>
            </InfoTip>
          </h1>
        </div>
        <div className="flex flex-wrap items-end gap-2">
          <div className="space-y-1">
            <Label className="text-xs">Rok</Label>
            <Input
              aria-label="Rok"
              type="number"
              className="w-24"
              value={year}
              onChange={e => setYear(Number(e.target.value) || year)}
            />
          </div>
          <div className="space-y-1">
            <Label className="text-xs">Miesiąc</Label>
            <select
              aria-label="Miesiąc"
              className={selectCls + ' w-36'}
              value={month}
              onChange={e => setMonth(Number(e.target.value))}
            >
              {MONTHS.map((m, i) => (
                <option key={m} value={i + 1}>
                  {m}
                </option>
              ))}
            </select>
          </div>
          <Button aria-label="Odśwież" variant="outline" size="icon" onClick={load} disabled={loading}>
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
          </Button>
          <Button variant="outline" onClick={() => window.print()}>
            <Printer className="mr-2 h-4 w-4" /> Drukuj
          </Button>
        </div>
      </div>

      {!ready && (
        <Card className="border-amber-500/40">
          <CardContent className="flex gap-2 p-4 text-sm">
            <AlertTriangle className="h-4 w-4 text-amber-700 dark:text-amber-400" /> Pełna księgowość zacznie działać po
            uruchomieniu skryptu SQL 044-pelna-ksiegowosc.sql.
          </CardContent>
        </Card>
      )}
      {ready && accounts.length === 0 && !loading && (
        <Card>
          <CardContent className="flex flex-wrap items-center justify-between gap-3 p-4 text-sm">
            Firma nie ma jeszcze planu kont. Wczytaj wzorcowy plan kont dla spółek (układ rodzajowy, bilans i RZiS
            porównawczy), potem dodaj analityki.
            {canEdit && (
              <Button onClick={() => post('init_chart', {}, () => 'Plan kont wczytany')} disabled={!!busy}>
                Wczytaj wzorcowy plan kont
              </Button>
            )}
          </CardContent>
        </Card>
      )}

      <Tabs value={tab} onValueChange={setTab}>
        <TabsList className="print:hidden">
          <TabsTrigger value="journal">Dziennik</TabsTrigger>
          <TabsTrigger value="turnover">Obroty i salda</TabsTrigger>
          <TabsTrigger value="ledger">Konto</TabsTrigger>
          <TabsTrigger value="accounts">Plan kont</TabsTrigger>
          {KSEF_ENABLED && <TabsTrigger value="ksef">Różnice z KSeF</TabsTrigger>}
          <TabsTrigger value="rmk">RMK</TabsTrigger>
          <TabsTrigger value="periods">Zamknięcie miesięcy</TabsTrigger>
        </TabsList>

        <TabsContent value="journal" className="space-y-4">
          <div className="flex flex-wrap items-center gap-2 print:hidden">
            {canEdit && (
              <>
                <Button
                  size="sm"
                  onClick={() =>
                    post(
                      'generate',
                      { month: ym },
                      j =>
                        `Dodano do bufora: ${j.added} dowodów${j.skipped ? `, pominięto już zadekretowane: ${j.skipped}` : ''}${
                          j.foreign_bank_skipped
                            ? `. Operacje z wyciągów w walucie obcej (${j.foreign_bank_skipped}) zadekretuj ręcznie: program nie przelicza jeszcze kursów i różnic kursowych`
                            : ''
                        }`,
                    )
                  }
                  disabled={!!busy || locked}
                >
                  {busy === 'generate' ? (
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  ) : (
                    <Wand2 className="mr-2 h-4 w-4" />
                  )}{' '}
                  Dekretuj dokumenty z {MONTHS[month - 1].toLowerCase()}
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={locked}
                  onClick={() =>
                    setPk({
                      journal: 'PK',
                      doc_number: `PK/${String(month).padStart(2, '0')}/${year}`,
                      doc_date: today(),
                      booking_date: `${ym}-${String(new Date(Date.UTC(year, month, 0)).getUTCDate()).padStart(2, '0')}`,
                      description: '',
                      lines: [
                        { account_number: '', side: 'Wn', amount: '' },
                        { account_number: '', side: 'Ma', amount: '' },
                      ],
                    })
                  }
                >
                  <Plus className="mr-2 h-4 w-4" /> Dowód PK
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() =>
                    confirm(
                      `Zaksięgować wszystkie dowody z bufora za ${MONTHS[month - 1].toLowerCase()}? Po zaksięgowaniu dowodu nie można zmienić.`,
                    ) && post('post', { month: ym }, j => `Zaksięgowano: ${j.posted}`)
                  }
                  disabled={!!busy || !bufferCount || locked}
                >
                  <CheckCheck className="mr-2 h-4 w-4" /> Zaksięguj bufor ({bufferCount})
                </Button>
                {fiscal?.status === 'closed' ? (
                  canReopen ? (
                    <Button size="sm" variant="ghost" onClick={() => setReopen('')}>
                      <LockOpen className="mr-2 h-4 w-4" /> Otwórz rok {year}
                    </Button>
                  ) : (
                    <span className="text-xs text-muted-foreground">
                      Rok {year} zamknięty (otworzyć może główna księgowa)
                    </span>
                  )
                ) : (
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() =>
                      confirm(`Zamknąć rok obrotowy ${year}? Nie będzie można księgować w tym roku.`) &&
                      post('close_year', { year }, () => 'Rok zamknięty')
                    }
                  >
                    <Lock className="mr-2 h-4 w-4" /> Zamknij rok {year}
                  </Button>
                )}
              </>
            )}
            {canEdit && !locked && bufferCount > 0 && (
              <>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() =>
                    setSel(
                      Object.fromEntries(
                        entries
                          .filter(e => e.status === 'buffer' && (e.ai_confidence ?? 0) >= 90)
                          .map(e => [e.id, true]),
                      ),
                    )
                  }
                >
                  Zaznacz pewne (≥ 90%)
                </Button>
                <Button
                  size="sm"
                  onClick={() =>
                    confirm(
                      `Zatwierdzić i zaksięgować zaznaczone dowody (${selIds.length})? Po zaksięgowaniu nie można ich zmienić.`,
                    ) && post('post', { ids: selIds }, j => `Zaksięgowano: ${j.posted}`).then(ok => ok && setSel({}))
                  }
                  disabled={!!busy || !selIds.length}
                >
                  <CheckCheck className="mr-2 h-4 w-4" /> Zatwierdź zaznaczone ({selIds.length})
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  title="AI podpowiada konta dla niepewnych propozycji (zakupy bez kategorii, wyciągi do wyjaśnienia). Każdą podpowiedź sprawdzasz przed zaksięgowaniem."
                  onClick={() =>
                    post('ai_suggest', { month: ym }, j =>
                      j.note
                        ? String(j.note)
                        : `AI sprawdziło ${j.checked} dowodów, zmieniło konto w ${j.changed}. Sprawdź je przed zatwierdzeniem.`,
                    )
                  }
                  disabled={!!busy || !lowCount}
                >
                  {busy === 'ai_suggest' ? (
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  ) : (
                    <Brain className="mr-2 h-4 w-4" />
                  )}{' '}
                  Podpowiedz konta AI ({lowCount})
                </Button>
              </>
            )}
            <Button size="sm" variant="ghost" onClick={showRules}>
              Zapamiętane konta
            </Button>
            {monthClosed && (
              <Badge className="gap-1" title="Zmiany w tym miesiącu tylko po otwarciu przez główną księgową">
                <Lock className="h-3 w-3" /> {MONTHS[month - 1]} zamknięty
              </Badge>
            )}
            <Button size="sm" variant="ghost" onClick={() => showHistory(`Historia roku ${year}`, '')}>
              <History className="mr-2 h-4 w-4" /> Historia roku
            </Button>
            <label className="ml-auto flex items-center gap-1 text-xs">
              <Switch checked={lowOnly} onCheckedChange={setLowOnly} /> Tylko niepewne
            </label>
            <select
              aria-label="Status zapisów"
              className="h-8 rounded border bg-transparent px-2 text-xs"
              value={statusFilter}
              onChange={e => setStatusFilter(e.target.value as typeof statusFilter)}
            >
              <option value="all">Bufor i zaksięgowane</option>
              <option value="buffer">Tylko bufor</option>
              <option value="posted">Tylko zaksięgowane</option>
            </select>
          </div>
          <Card>
            <CardContent className="overflow-x-auto p-0">
              <Table className="text-xs">
                <TableHeader>
                  <TableRow>
                    <TableHead className="w-6" />
                    <TableHead>Poz.</TableHead>
                    <TableHead>Data</TableHead>
                    <TableHead>Dziennik</TableHead>
                    <TableHead>Dowód</TableHead>
                    <TableHead>Opis</TableHead>
                    <TableHead className="text-right">Kwota</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="print:hidden" />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {shown.length === 0 && (
                    <TableRow>
                      <TableCell colSpan={9}>
                        <EmptyState
                          title="Brak dowodów w tym miesiącu"
                          hint="Dowody księgowe powstają z faktur sprzedaży, kosztów i wyciągów bankowych tego miesiąca."
                          actions={[
                            { label: 'Wystaw fakturę', href: '/invoices/new' },
                            { label: 'Dodaj koszt', href: '/invoices/cost' },
                          ]}
                        />
                      </TableCell>
                    </TableRow>
                  )}
                  {shown.map(e => {
                    const total = e.gl_lines.filter(l => l.side === 'Wn').reduce((s, l) => s + Number(l.amount), 0)
                    const isOpen = open[e.id]
                    return (
                      <Fragment key={e.id}>
                        <TableRow className="cursor-pointer" onClick={() => setOpen(o => ({ ...o, [e.id]: !o[e.id] }))}>
                          <TableCell>
                            <div className="flex items-center gap-1">
                              {canEdit && e.status === 'buffer' && !locked && (
                                <input
                                  type="checkbox"
                                  className="h-3.5 w-3.5"
                                  checked={!!sel[e.id]}
                                  onClick={ev => ev.stopPropagation()}
                                  onChange={ev => setSel(x => ({ ...x, [e.id]: ev.target.checked }))}
                                  aria-label="Zaznacz do zatwierdzenia"
                                />
                              )}
                              {isOpen ? (
                                <ChevronDown className="h-3.5 w-3.5" />
                              ) : (
                                <ChevronRight className="h-3.5 w-3.5" />
                              )}
                            </div>
                          </TableCell>
                          <TableCell>{e.entry_no ?? '—'}</TableCell>
                          <TableCell className="whitespace-nowrap">{e.booking_date}</TableCell>
                          <TableCell title={JOURNALS[e.journal]}>{e.journal}</TableCell>
                          <TableCell>{e.doc_number}</TableCell>
                          <TableCell>
                            {e.description}
                            {e.counterparty_name && (
                              <span className="text-muted-foreground"> · {e.counterparty_name}</span>
                            )}
                          </TableCell>
                          <TableCell className="text-right tabular-nums">{pln(total)}</TableCell>
                          <TableCell>
                            <div className="flex flex-wrap gap-1">
                              <Badge variant={e.status === 'posted' ? 'default' : 'outline'}>
                                {e.status === 'posted' ? 'Zaksięgowany' : 'Bufor'}
                              </Badge>
                              {e.status === 'buffer' && e.ai_confidence != null && (
                                <Badge
                                  variant="outline"
                                  className={confCls(e.ai_confidence)}
                                  title={e.ai_reason ?? undefined}
                                >
                                  Pewność {e.ai_confidence}%
                                </Badge>
                              )}
                              {e.reversal_of && (
                                <Badge variant="outline" className="border-rose-500/50 text-rose-600">
                                  Storno
                                </Badge>
                              )}
                              {reversedBy[e.id] && (
                                <Badge
                                  variant="outline"
                                  className="border-rose-500/50 text-rose-600"
                                  title={
                                    reversedBy[e.id].status === 'buffer'
                                      ? 'Storno czeka w buforze'
                                      : 'Storno zaksięgowane'
                                  }
                                >
                                  Stornowany: {reversedBy[e.id].doc_number}
                                </Badge>
                              )}
                            </div>
                          </TableCell>
                          <TableCell className="whitespace-nowrap print:hidden" onClick={ev => ev.stopPropagation()}>
                            <Button
                              size="icon"
                              variant="ghost"
                              className="h-7 w-7"
                              title="Historia zmian"
                              onClick={() => showHistory(`Historia dowodu ${e.doc_number}`, `&entry_id=${e.id}`)}
                            >
                              <History className="h-3.5 w-3.5" />
                            </Button>
                            {canEdit && e.status === 'posted' && !e.reversal_of && !reversedBy[e.id] && !locked && (
                              <Button
                                size="sm"
                                variant="ghost"
                                className="h-7 px-2 text-xs"
                                title="Storno: odwraca zaksięgowany dowód nowym dowodem w buforze"
                                onClick={() =>
                                  setStorno({
                                    entry: e,
                                    booking_date: today().slice(0, 4) === String(year) ? today() : e.booking_date,
                                    reason: '',
                                    kind: 'red',
                                  })
                                }
                              >
                                <Undo2 className="mr-1 h-3.5 w-3.5" /> Storno
                              </Button>
                            )}
                            {canEdit && e.status === 'buffer' && !locked && (
                              <>
                                <Button
                                  size="icon"
                                  variant="ghost"
                                  className="h-7 w-7"
                                  title="Zaksięguj"
                                  onClick={() => post('post', { ids: [e.id] }, () => 'Zaksięgowano')}
                                >
                                  <CheckCheck className="h-3.5 w-3.5" />
                                </Button>
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  className="h-7 px-2 text-xs"
                                  title={
                                    e.source_key
                                      ? 'Popraw propozycję: zmienione konto kosztu albo konto z wyciągu zostanie zapamiętane dla tego kontrahenta'
                                      : undefined
                                  }
                                  onClick={() =>
                                    setPk({
                                      id: e.id,
                                      journal: e.journal,
                                      doc_number: e.doc_number,
                                      doc_date: e.doc_date,
                                      booking_date: e.booking_date,
                                      description: e.description,
                                      lines: e.gl_lines.map(l => ({ ...l, amount: String(l.amount) })),
                                    })
                                  }
                                >
                                  Edytuj
                                </Button>
                                <Button
                                  size="icon"
                                  variant="ghost"
                                  className="h-7 w-7"
                                  title="Usuń z bufora"
                                  onClick={() => post('delete_entry', { id: e.id }, () => 'Usunięto z bufora')}
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </Button>
                              </>
                            )}
                          </TableCell>
                        </TableRow>
                        {isOpen && e.ai_reason && (
                          <TableRow className="bg-muted/40">
                            <TableCell />
                            <TableCell colSpan={8} className="text-muted-foreground">
                              Dlaczego tak: {e.ai_reason}
                            </TableCell>
                          </TableRow>
                        )}
                        {isOpen &&
                          e.gl_lines.map((l, i) => (
                            <TableRow key={e.id + i} className="bg-muted/40">
                              <TableCell />
                              <TableCell colSpan={3} className="text-muted-foreground">
                                {l.side === 'Wn' ? 'Wn' : 'Ma'} {l.account_number}
                              </TableCell>
                              <TableCell>{l.settlement_doc}</TableCell>
                              <TableCell className="text-muted-foreground">
                                {[
                                  accounts.find(a => a.number === l.account_number)?.name,
                                  l.counterparty_name,
                                  l.description,
                                ]
                                  .filter(Boolean)
                                  .join(' · ')}
                              </TableCell>
                              <TableCell className="text-right tabular-nums">{pln(Number(l.amount))}</TableCell>
                              <TableCell colSpan={2} />
                            </TableRow>
                          ))}
                      </Fragment>
                    )
                  })}
                </TableBody>
                {statusFilter !== 'buffer' && (
                  <TableFooter>
                    <TableRow>
                      <TableCell colSpan={6}>
                        Z przeniesienia (zaksięgowane przed {MONTHS[month - 1].toLowerCase()})
                      </TableCell>
                      <TableCell className="text-right tabular-nums">{pln(carry) || '0,00'}</TableCell>
                      <TableCell colSpan={2} />
                    </TableRow>
                    <TableRow>
                      <TableCell colSpan={6}>Obroty miesiąca (zaksięgowane)</TableCell>
                      <TableCell className="text-right tabular-nums">{pln(monthTurnover) || '0,00'}</TableCell>
                      <TableCell colSpan={2} />
                    </TableRow>
                    <TableRow className="font-semibold">
                      <TableCell colSpan={6}>Narastająco od początku roku</TableCell>
                      <TableCell className="text-right tabular-nums">
                        {pln(Math.round((carry + monthTurnover) * 100) / 100) || '0,00'}
                      </TableCell>
                      <TableCell colSpan={2} />
                    </TableRow>
                  </TableFooter>
                )}
              </Table>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="turnover" className="space-y-4">
          <div className="flex flex-wrap gap-4 text-sm print:hidden">
            <label className="flex items-center gap-2">
              <Switch checked={buffer} onCheckedChange={setBuffer} /> Z buforem
            </label>
            <label className="flex items-center gap-2">
              <Switch checked={analytic} onCheckedChange={setAnalytic} /> Konta analityczne
            </label>
          </div>
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-base">
                Zestawienie obrotów i sald: {MONTHS[month - 1].toLowerCase()} {year}
              </CardTitle>
            </CardHeader>
            <CardContent className="overflow-x-auto p-0">
              <Table className="text-xs">
                <TableHeader>
                  <TableRow>
                    <TableHead>Konto</TableHead>
                    <TableHead>Nazwa</TableHead>
                    <TableHead className="text-right">BO Wn</TableHead>
                    <TableHead className="text-right">BO Ma</TableHead>
                    <TableHead className="text-right">Obroty mies. Wn</TableHead>
                    <TableHead className="text-right">Obroty mies. Ma</TableHead>
                    <TableHead className="text-right">Narastająco Wn</TableHead>
                    <TableHead className="text-right">Narastająco Ma</TableHead>
                    <TableHead className="text-right">Saldo Wn</TableHead>
                    <TableHead className="text-right">Saldo Ma</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows.map(r => (
                    <TableRow
                      key={r.number}
                      className="cursor-pointer"
                      onClick={() => {
                        setAccount(r.number)
                        setTab('ledger')
                      }}
                    >
                      <TableCell className="font-medium">{r.number}</TableCell>
                      <TableCell>{r.name}</TableCell>
                      {(['boWn', 'boMa', 'periodWn', 'periodMa', 'cumWn', 'cumMa', 'saldoWn', 'saldoMa'] as const).map(
                        k => (
                          <TableCell key={k} className="text-right tabular-nums">
                            {pln(r[k])}
                          </TableCell>
                        ),
                      )}
                    </TableRow>
                  ))}
                </TableBody>
                <TableFooter>
                  <TableRow className="font-semibold">
                    <TableCell colSpan={2}>Razem</TableCell>
                    {(['boWn', 'boMa', 'periodWn', 'periodMa', 'cumWn', 'cumMa', 'saldoWn', 'saldoMa'] as const).map(
                      k => (
                        <TableCell key={k} className="text-right tabular-nums">
                          {pln(rows.reduce((s, r) => s + r[k], 0))}
                        </TableCell>
                      ),
                    )}
                  </TableRow>
                </TableFooter>
              </Table>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="ledger" className="space-y-4">
          <div className="flex flex-wrap items-end gap-3 print:hidden">
            <div className="space-y-1">
              <Label className="text-xs">Konto</Label>
              <select
                aria-label="Konto"
                className={selectCls + ' w-72'}
                value={account}
                onChange={e => setAccount(e.target.value)}
              >
                {accounts.map(a => (
                  <option key={a.number} value={a.number}>
                    {a.number} {a.name}
                  </option>
                ))}
              </select>
            </div>
            <label className="flex items-center gap-2 text-sm">
              <Switch checked={buffer} onCheckedChange={setBuffer} /> Z buforem
            </label>
          </div>
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-base">
                Konto {account} {accounts.find(a => a.number === account)?.name}: {year}
              </CardTitle>
            </CardHeader>
            <CardContent className="overflow-x-auto p-0">
              <Table className="text-xs">
                <TableHeader>
                  <TableRow>
                    <TableHead>Data</TableHead>
                    <TableHead>Poz.</TableHead>
                    <TableHead>Dowód</TableHead>
                    <TableHead>Opis</TableHead>
                    <TableHead>Kontrahent</TableHead>
                    <TableHead className="text-right">Wn</TableHead>
                    <TableHead className="text-right">Ma</TableHead>
                    <TableHead className="text-right">Saldo</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {ledger.length === 0 && (
                    <TableRow>
                      <TableCell colSpan={8} className="py-8 text-center text-muted-foreground">
                        Brak zapisów
                      </TableCell>
                    </TableRow>
                  )}
                  {ledger.map((l, i) => {
                    running += l.side === 'Wn' ? l.amount : -l.amount
                    return (
                      <TableRow key={i} className={l.status === 'buffer' ? 'italic text-muted-foreground' : ''}>
                        <TableCell className="whitespace-nowrap">{l.booking_date}</TableCell>
                        <TableCell>{l.entry_no ?? 'bufor'}</TableCell>
                        <TableCell>
                          {l.doc_number}
                          {l.account_number !== account && (
                            <span className="text-muted-foreground"> ({l.account_number})</span>
                          )}
                        </TableCell>
                        <TableCell>{l.description}</TableCell>
                        <TableCell>{l.counterparty_name}</TableCell>
                        <TableCell className="text-right tabular-nums">
                          {l.side === 'Wn' ? pln(l.amount) : ''}
                        </TableCell>
                        <TableCell className="text-right tabular-nums">
                          {l.side === 'Ma' ? pln(l.amount) : ''}
                        </TableCell>
                        <TableCell className="text-right tabular-nums">
                          {running >= 0 ? `${pln(running) || '0,00'} Wn` : `${pln(-running)} Ma`}
                        </TableCell>
                      </TableRow>
                    )
                  })}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="accounts" className="space-y-4">
          {canEdit && ready && (
            <Card className="print:hidden">
              <CardHeader className="pb-2">
                <CardTitle className="text-base">Dodaj konto</CardTitle>
                <CardDescription>
                  Analityka (np. 402-1 Usługi IT) dziedziczy pozycję bilansu / RZiS z konta syntetycznego.
                </CardDescription>
              </CardHeader>
              <CardContent className="flex flex-wrap items-end gap-2">
                <Input
                  className="w-32"
                  placeholder="Numer"
                  value={newAcc.number}
                  onChange={e => setNewAcc(s => ({ ...s, number: e.target.value }))}
                />
                <Input
                  className="w-72"
                  placeholder="Nazwa"
                  value={newAcc.name}
                  onChange={e => setNewAcc(s => ({ ...s, name: e.target.value }))}
                />
                <Button
                  onClick={async () => {
                    if (await post('add_account', newAcc, () => 'Konto dodane')) setNewAcc({ number: '', name: '' })
                  }}
                  disabled={!!busy}
                >
                  Dodaj
                </Button>
                {accounts.length > 0 && (
                  <Button
                    variant="outline"
                    onClick={() => post('init_chart', {}, () => 'Uzupełniono brakujące konta wzorcowe')}
                  >
                    Uzupełnij wzorcowe
                  </Button>
                )}
              </CardContent>
            </Card>
          )}
          <Card>
            <CardContent className="overflow-x-auto p-0">
              <Table className="text-xs">
                <TableHeader>
                  <TableRow>
                    <TableHead>Numer</TableHead>
                    <TableHead>Nazwa</TableHead>
                    <TableHead>Typ</TableHead>
                    <TableHead>Bilans</TableHead>
                    <TableHead>RZiS</TableHead>
                    <TableHead>Rozrachunkowe</TableHead>
                    <TableHead className="print:hidden" />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {accounts.map(a => (
                    <TableRow key={a.number}>
                      <TableCell className="font-medium">{a.number}</TableCell>
                      <TableCell>{a.name}</TableCell>
                      <TableCell>{a.type}</TableCell>
                      <TableCell>
                        {[a.bs_position, a.bs_position_credit]
                          .filter(Boolean)
                          .filter((v, i, arr) => arr.indexOf(v) === i)
                          .join(' / ')}
                      </TableCell>
                      <TableCell>{a.pl_position}</TableCell>
                      <TableCell>{a.settlement ? 'tak' : ''}</TableCell>
                      <TableCell className="print:hidden">
                        {canEdit && (
                          <Button
                            aria-label="Usuń"
                            size="icon"
                            variant="ghost"
                            className="h-7 w-7"
                            onClick={() =>
                              confirm(`Usunąć konto ${a.number}?`) &&
                              post('delete_account', { number: a.number }, () => 'Konto usunięte')
                            }
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="ksef">
          {cid && (
            <KsefDiffPanel companyId={cid} month={ym} monthLabel={`${MONTHS[month - 1].toLowerCase()} ${year}`} />
          )}
        </TabsContent>

        <TabsContent value="rmk">{cid && tab === 'rmk' && <RmkPanel companyId={cid} />}</TabsContent>
        <TabsContent value="periods">
          {cid && tab === 'periods' && <PeriodsPanel companyId={cid} year={year} />}
        </TabsContent>
      </Tabs>

      <Dialog open={!!pk} onOpenChange={o => !o && setPk(null)}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-3xl">
          <DialogHeader>
            <DialogTitle>{pk?.id ? 'Edytuj dowód' : 'Nowy dowód księgowy'}</DialogTitle>
            <DialogDescription>Dowód trafia do bufora. Suma Wn musi równać się sumie Ma.</DialogDescription>
          </DialogHeader>
          {pk && (
            <div className="space-y-3">
              <div className="grid gap-2 sm:grid-cols-4">
                <div className="space-y-1">
                  <Label className="text-xs">Dziennik</Label>
                  <select
                    aria-label="Dziennik"
                    className={selectCls}
                    value={pk.journal}
                    onChange={e => setPk({ ...pk, journal: e.target.value })}
                  >
                    {Object.entries(JOURNALS).map(([k, l]) => (
                      <option key={k} value={k}>
                        {k}: {l}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">Nr dowodu</Label>
                  <Input
                    aria-label="Nr dowodu"
                    value={pk.doc_number}
                    onChange={e => setPk({ ...pk, doc_number: e.target.value })}
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">Data dowodu</Label>
                  <Input
                    aria-label="Data dowodu"
                    type="date"
                    value={pk.doc_date}
                    onChange={e => setPk({ ...pk, doc_date: e.target.value })}
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">Data księgowania</Label>
                  <Input
                    aria-label="Data księgowania"
                    type="date"
                    value={pk.booking_date}
                    onChange={e => setPk({ ...pk, booking_date: e.target.value })}
                  />
                </div>
                <div className="space-y-1 sm:col-span-4">
                  <Label className="text-xs">Opis</Label>
                  <Input
                    aria-label="Opis"
                    value={pk.description}
                    onChange={e => setPk({ ...pk, description: e.target.value })}
                  />
                </div>
              </div>
              {pk.lines.map((l, i) => {
                const upd = (patch: Partial<Line>) =>
                  setPk({ ...pk, lines: pk.lines.map((x, j) => (j === i ? { ...x, ...patch } : x)) })
                return (
                  <div key={i} className="grid items-end gap-2 sm:grid-cols-[80px_1fr_120px_1fr_32px]">
                    <select
                      className={selectCls}
                      value={l.side}
                      onChange={e => upd({ side: e.target.value as 'Wn' | 'Ma' })}
                    >
                      <option>Wn</option>
                      <option>Ma</option>
                    </select>
                    <Input
                      list="gl-accounts"
                      placeholder="Konto"
                      value={l.account_number}
                      onChange={e => upd({ account_number: e.target.value })}
                    />
                    <Input
                      placeholder="Kwota"
                      value={String(l.amount)}
                      onChange={e => upd({ amount: e.target.value })}
                    />
                    <Input
                      placeholder="Kontrahent / opis"
                      value={l.counterparty_name ?? ''}
                      onChange={e => upd({ counterparty_name: e.target.value })}
                    />
                    <Button
                      aria-label="Usuń"
                      size="icon"
                      variant="ghost"
                      onClick={() => setPk({ ...pk, lines: pk.lines.filter((_, j) => j !== i) })}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                )
              })}
              <datalist id="gl-accounts">
                {accounts.map(a => (
                  <option key={a.number} value={a.number}>
                    {a.name}
                  </option>
                ))}
              </datalist>
              <div className="flex items-center justify-between">
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() =>
                    setPk({
                      ...pk,
                      lines: [
                        ...pk.lines,
                        {
                          account_number: '',
                          side: pkBalance > 0 ? 'Ma' : 'Wn',
                          amount: pkBalance ? String(Math.abs(pkBalance)) : '',
                        },
                      ],
                    })
                  }
                >
                  <Plus className="mr-1 h-3.5 w-3.5" /> Zapis
                </Button>
                <span className={`text-sm ${pkBalance ? 'text-destructive' : 'text-muted-foreground'}`}>
                  {pkBalance ? `Różnica Wn − Ma: ${pkBalance.toFixed(2)}` : 'Dowód się bilansuje'}
                </span>
              </div>
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setPk(null)}>
              Anuluj
            </Button>
            <Button
              disabled={!!busy || !!pkBalance}
              onClick={async () => {
                if (
                  pk &&
                  (await post('save_entry', { id: pk.id, entry: pk }, j =>
                    j.learned ? `Dowód zapisany. ${j.learned}` : 'Dowód zapisany w buforze',
                  ))
                )
                  setPk(null)
              }}
            >
              Zapisz do bufora
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog open={!!storno} onOpenChange={o => !o && setStorno(null)}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Storno dowodu {storno?.entry.doc_number}</DialogTitle>
            <DialogDescription>
              Zaksięgowanego dowodu nie można zmienić ani usunąć. Storno dodaje do bufora nowy dowód, który go odwraca.
              Po zaksięgowaniu storna wprowadź poprawny dowód.
            </DialogDescription>
          </DialogHeader>
          {storno && (
            <div className="space-y-3 text-sm">
              <div className="space-y-1">
                <Label className="text-xs">Data storna</Label>
                <Input
                  aria-label="Data storna"
                  type="date"
                  value={storno.booking_date}
                  onChange={e => setStorno({ ...storno, booking_date: e.target.value })}
                />
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Rodzaj</Label>
                <select
                  aria-label="Rodzaj"
                  className={selectCls}
                  value={storno.kind}
                  onChange={e => setStorno({ ...storno, kind: e.target.value as 'red' | 'black' })}
                >
                  <option value="red">
                    Czerwone: te same konta i strony, kwoty z minusem (obroty się nie zwiększają)
                  </option>
                  <option value="black">Czarne: strony zamienione Wn ↔ Ma, kwoty dodatnie</option>
                </select>
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Powód (trafia do opisu i historii zmian)</Label>
                <Textarea
                  aria-label="Powód (trafia do opisu i historii zmian)"
                  rows={2}
                  value={storno.reason}
                  onChange={e => setStorno({ ...storno, reason: e.target.value })}
                  placeholder="np. błędne konto kosztów"
                />
              </div>
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setStorno(null)}>
              Anuluj
            </Button>
            <Button
              disabled={!!busy || !storno || storno.reason.trim().length < 5}
              onClick={async () => {
                if (
                  storno &&
                  (await post(
                    'reverse',
                    {
                      id: storno.entry.id,
                      booking_date: storno.booking_date,
                      reason: storno.reason,
                      kind: storno.kind,
                    },
                    j => `Storno ${j.doc_number} jest w buforze. Zaksięguj je.`,
                  ))
                )
                  setStorno(null)
              }}
            >
              Dodaj storno do bufora
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={reopen !== null} onOpenChange={o => !o && setReopen(null)}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Otworzyć zamknięty rok {year}?</DialogTitle>
            <DialogDescription>
              Po otwarciu można znów księgować w tym roku. Powód i osoba zostaną zapisane w historii zmian ksiąg.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-1">
            <Label className="text-xs">Powód otwarcia</Label>
            <Textarea
              aria-label="Powód otwarcia"
              rows={3}
              value={reopen ?? ''}
              onChange={e => setReopen(e.target.value)}
              placeholder="np. korekta faktury zakupu otrzymana po zamknięciu roku"
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setReopen(null)}>
              Anuluj
            </Button>
            <Button
              disabled={!!busy || (reopen ?? '').trim().length < 5}
              onClick={async () => {
                if (await post('reopen_year', { year, reason: reopen }, () => 'Rok otwarty')) setReopen(null)
              }}
            >
              Otwórz rok
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={rules !== null} onOpenChange={o => !o && setRules(null)}>
        <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>Zapamiętane konta</DialogTitle>
            <DialogDescription>
              Gdy poprawiasz konto w propozycji zakupu albo operacji „do wyjaśnienia” z wyciągu, system zapamiętuje
              wybór dla dostawcy (NIP) albo kontrahenta z wyciągu i stosuje go przy następnej dekretacji.
            </DialogDescription>
          </DialogHeader>
          {!rules?.length ? (
            <p className="py-4 text-sm text-muted-foreground">
              Nic jeszcze nie zapamiętano. Popraw konto w propozycji w buforze („Edytuj”), a system się nauczy.
            </p>
          ) : (
            <Table className="text-xs">
              <TableHeader>
                <TableRow>
                  <TableHead>Rodzaj</TableHead>
                  <TableHead>Kontrahent</TableHead>
                  <TableHead>Konto</TableHead>
                  <TableHead className="text-right">Użyto</TableHead>
                  <TableHead />
                </TableRow>
              </TableHeader>
              <TableBody>
                {rules.map(r => (
                  <TableRow key={r.kind + r.match_key}>
                    <TableCell>{r.kind === 'purchase' ? 'Zakup' : 'Wyciąg'}</TableCell>
                    <TableCell>
                      {r.match_label ?? r.match_key}
                      {r.kind === 'purchase' && <span className="text-muted-foreground"> · NIP {r.match_key}</span>}
                    </TableCell>
                    <TableCell>
                      {r.account_number}{' '}
                      <span className="text-muted-foreground">
                        {accounts.find(a => a.number === r.account_number)?.name}
                      </span>
                    </TableCell>
                    <TableCell className="text-right">{r.hits}</TableCell>
                    <TableCell>
                      {canEdit && (
                        <Button
                          size="icon"
                          variant="ghost"
                          className="h-7 w-7"
                          title="Zapomnij"
                          onClick={async () => {
                            if (await post('delete_rule', { kind: r.kind, match_key: r.match_key }, () => 'Usunięto'))
                              setRules(rs => (rs ?? []).filter(x => x !== r))
                          }}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </DialogContent>
      </Dialog>

      <Dialog open={!!history} onOpenChange={o => !o && setHistory(null)}>
        <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>{history?.title}</DialogTitle>
            <DialogDescription>
              Każda zmiana w księgach jest zapisywana: kto, kiedy i co zmienił. Tej historii nie można edytować.
            </DialogDescription>
          </DialogHeader>
          {!history?.events ? (
            <div className="flex justify-center py-6">
              <Loader2 className="h-5 w-5 animate-spin" />
            </div>
          ) : history.events.length === 0 ? (
            <p className="py-4 text-sm text-muted-foreground">
              Brak zapisanych zmian (historia działa od wdrożenia tej funkcji).
            </p>
          ) : (
            <Table className="text-xs">
              <TableHeader>
                <TableRow>
                  <TableHead>Kiedy</TableHead>
                  <TableHead>Kto</TableHead>
                  <TableHead>Co</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {history.events.map(ev => (
                  <TableRow key={ev.id}>
                    <TableCell className="whitespace-nowrap">
                      {new Date(ev.created_at).toLocaleString(APP_LOCALE)}
                    </TableCell>
                    <TableCell>
                      {ev.actor_name}
                      {ev.action && <span className="text-muted-foreground"> · {ACTIONS[ev.action] ?? ev.action}</span>}
                    </TableCell>
                    <TableCell>{describeEvent(ev)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </DialogContent>
      </Dialog>
    </div>
  )
}

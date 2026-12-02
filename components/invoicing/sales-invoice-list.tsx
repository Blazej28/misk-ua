'use client'

import { ApprovalBadge } from '@/components/approvals/approval-badge'
import { CommentCount, useCommentCounts } from '@/components/comments/comment-count'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { AlertTriangle, CloudUpload, FileSpreadsheet, FileText, Landmark, Loader2, Plus, Repeat, Search, Settings } from 'lucide-react'
import { usePageSearch } from '@/lib/page-search'
import { toast } from 'sonner'
import { Checkbox } from '@/components/ui/checkbox'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { FilterToggle, MonthPicker, UnpaidToggle, currentMonth, monthRange } from './month-picker'
import { api, authorshipShort, INVOICE_STATUS, KSEF_STATUS, ksefStatusOf, type SalesInvoiceListRow } from './api'
import { CollapsibleStats } from './collapsible-stats'
import { ListHeader, ListHero, StatCard, StatGrid } from './list-layout'
import { ProjectSelect, type ProjectChoice } from './project-select'
import { createCompanyProject } from './purchase-project-picker'
import { useModuleEnabled, useOptInModuleOn } from '@/lib/use-company-access'
import { CashSalesPanel, type CashTotals } from './cash-sales-panel'
import { SalesInvoiceRowMenu } from './sales-invoice-row-menu'
import { ksefDeadlineInfo, shortDate } from '@/lib/ksef/offline-deadline'

const KIND_BADGE: Record<string, string> = { KOR: 'korekta', ZAL: 'zaliczkowa', ROZ: 'końcowa', PRO: 'proforma' }
const fmtDate = (d: string | null) => (d ? new Date(d + 'T12:00:00').toLocaleDateString('pl-PL') : '—')


const money = (v: number, c: string) =>
  new Intl.NumberFormat('pl-PL', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Number(v)) + ' ' + c

/** Lista faktur wystawionych w aplikacji. */
export function SalesInvoiceList({ companyId }: { companyId: string }) {
  const [rows, setRows] = useState<SalesInvoiceListRow[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  // Pole „Szukaj” połączone z lupą w górnym pasku; zapytanie idzie po 300 ms bez pisania
  const searchInput = useRef<HTMLInputElement>(null)
  const [qText, setQ, q] = usePageSearch('Szukaj: nabywca, NIP, numer', () => {
    searchInput.current?.scrollIntoView({ block: 'center', behavior: 'smooth' })
    searchInput.current?.focus({ preventScroll: true })
  })
  const loadSeq = useRef(0)
  const [status, setStatus] = useState('all')
  const [ksef, setKsef] = useState('all')
  const [month, setMonth] = useState(currentMonth())
  const [unpaid, setUnpaid] = useState(false)
  // Sprzedaż z kasy fiskalnej w wybranym miesiącu (wliczana do sprzedaży netto i VAT)
  const [cash, setCash] = useState<CashTotals>({ count: 0, receipts: 0, net: 0, vat: 0, gross: 0 })
  // „Bez projektu” — faktury do ręcznego przypisania (link z powiadomienia: ?bez_projektu=1)
  const [noProject, setNoProject] = useState(false)
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [sending, setSending] = useState(false)
  const [projects, setProjects] = useState<ProjectChoice[]>([])
  const router = useRouter()
  // Moduły wyłączone w firmie: bez kolumny „Projekt” i przycisku „Cykliczne”
  const projectsOn = useModuleEnabled(companyId, 'projects')
  const { counts: saleComments } = useCommentCounts(companyId, 'sale')
  const { counts: ksefComments } = useCommentCounts(companyId, 'ksef')
  const recurringOn = useModuleEnabled(companyId, 'recurring')
  // Kasa fiskalna: karta tylko, gdy firma włączyła moduł (Ustawienia faktur → Kasa fiskalna)
  const cashOn = useOptInModuleOn(companyId, 'cash_register')
  useEffect(() => {
    if (!cashOn) setCash({ count: 0, receipts: 0, net: 0, vat: 0, gross: 0 })
  }, [cashOn])

  useEffect(() => {
    let off = false
    api<{ projects: ProjectChoice[] }>(`/api/projects?company_id=${companyId}`)
      .then(r => !off && setProjects(r.projects.map(p => ({ id: p.id, name: p.name, status: p.status }))))
      .catch(() => {})
    return () => {
      off = true
    }
  }, [companyId])

  const assignProject = (r: SalesInvoiceListRow, projectId: string | null) =>
    api('/api/invoicing/retention', {
      method: 'POST',
      body: JSON.stringify({ source: r.source === 'ksef' ? 'ksef' : 'app', id: r.id, project_id: projectId }),
    })
  const setRowProject = (r: SalesInvoiceListRow, projectId: string | null) =>
    setRows(prev => prev.map(x => (x.id === r.id && x.source === r.source ? { ...x, project_id: projectId } : x)))

  const changeProject = async (r: SalesInvoiceListRow, projectId: string | null) => {
    const prev = r.project_id ?? null
    setRowProject(r, projectId)
    try {
      await assignProject(r, projectId)
      toast.success(projectId ? 'Dołączono do projektu' : 'Odłączono od projektu')
    } catch (e) {
      setRowProject(r, prev)
      toast.error((e as Error).message)
    }
  }

  const createProjectFor = async (r: SalesInvoiceListRow, name: string) => {
    try {
      const p = await createCompanyProject(companyId, name)
      setProjects(list => [p, ...list])
      await assignProject(r, p.id)
      setRowProject(r, p.id)
      toast.success(`Utworzono projekt „${p.name}” i dołączono fakturę`)
    } catch (e) {
      toast.error((e as Error).message)
      throw e
    }
  }

  const stats = useMemo(() => {
    const today = new Date().toISOString().slice(0, 10)
    const real = rows.filter(r => r.status === 'issued' && r.kind !== 'PRO')
    const isPln = (r: SalesInvoiceListRow) => (r.currency || 'PLN') === 'PLN'
    // Faktury walutowe liczymy w PLN (kurs NBP z dnia roboczego przed wystawieniem); bez kursu pomijamy
    const pln = real.filter(r => isPln(r) || r.gross_pln != null)
    const r2 = (n: number) => Math.round(n * 100) / 100
    const val = (r: SalesInvoiceListRow, k: 'net' | 'vat' | 'gross') => Number((isPln(r) ? r[`${k}_total`] : r[`${k}_pln`]) ?? 0)
    // Do zapłaty w walucie × kurs faktury
    const left = (r: SalesInvoiceListRow) => {
      if (r.payment_status === 'paid' || !r.payment_status) return 0
      const l = Math.max(0, Number(r.gross_total) - Number(r.paid_amount ?? 0))
      return isPln(r) || !Number(r.gross_total) ? l : (l * Number(r.gross_pln ?? 0)) / Number(r.gross_total)
    }
    const overdue = pln.filter(r => left(r) > 0 && r.due_date && r.due_date < today)
    return {
      count: real.length,
      drafts: rows.filter(r => r.status === 'draft').length,
      foreign: real.length - pln.length,
      converted: pln.filter(r => !isPln(r)).length,
      net: r2(pln.reduce((s, r) => s + val(r, 'net'), 0)),
      vat: r2(pln.reduce((s, r) => s + val(r, 'vat'), 0)),
      gross: r2(pln.reduce((s, r) => s + val(r, 'gross'), 0)),
      due: r2(pln.reduce((s, r) => s + left(r), 0)),
      overdue: r2(overdue.reduce((s, r) => s + left(r), 0)),
      overdueCount: overdue.length,
    }
  }, [rows])

  const load = useCallback(async () => {
    const seq = ++loadSeq.current
    setLoading(true)
    setError(null)
    try {
      const p = new URLSearchParams({ company_id: companyId, status, ksef, include_ksef: '1' })
      if (q) p.set('q', q)
      const range = monthRange(month)
      if (range) {
        p.set('from', range.from)
        p.set('to', range.to)
      }
      if (unpaid) p.set('payment', 'unpaid')
      const r = await api<{ invoices: SalesInvoiceListRow[] }>(`/api/invoicing/invoices?${p}`)
      // Odpowiedź starszego zapytania nie nadpisuje nowszej
      if (seq !== loadSeq.current) return
      // Filtr przy wczytaniu: przypisana faktura zostaje na liście do odświeżenia
      setRows(noProject && projectsOn ? r.invoices.filter(x => !x.project_id && x.kind !== 'PRO') : r.invoices)
    } catch (e) {
      if (seq === loadSeq.current) setError((e as Error).message)
    } finally {
      if (seq === loadSeq.current) setLoading(false)
    }
  }, [companyId, status, ksef, q, month, unpaid, noProject, projectsOn])

  useEffect(() => {
    if (new URLSearchParams(window.location.search).get('bez_projektu') === '1') {
      setNoProject(true)
      setMonth('all')
    }
  }, [])

  useEffect(() => {
    const t = setTimeout(load, 250)
    return () => clearTimeout(t)
  }, [load])

  const sendable = (r: SalesInvoiceListRow) => (r.source ?? 'app') === 'app' && r.status === 'issued' && r.kind !== 'PRO' && !r.oss_country && ['not_sent', 'rejected', 'error'].includes(r.ksef_status)
  const toggle = (id: string, on: boolean) =>
    setSelected(prev => {
      const n = new Set(prev)
      if (on) n.add(id)
      else n.delete(id)
      return n
    })

  const deletable = (r: SalesInvoiceListRow) =>
    (r.source ?? 'app') === 'app' && !['queued', 'sending', 'processing', 'accepted'].includes(r.ksef_status)
  const remove = async (r: SalesInvoiceListRow) => {
    const msg =
      r.status === 'draft'
        ? 'Usunąć szkic?'
        : `Usunąć fakturę ${r.number ?? ''}? Nie była wysłana do KSeF, więc zniknie całkowicie. Jeśli to ostatni numer, następna faktura dostanie ten sam numer.`
    if (!window.confirm(msg)) return
    try {
      await api(`/api/invoicing/invoices/${r.id}`, { method: 'DELETE' })
      toast.success('Faktura usunięta')
      setSelected(prev => {
        const n = new Set(prev)
        n.delete(r.id)
        return n
      })
      await load()
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  const togglePaid = async (r: SalesInvoiceListRow) => {
    const paid = r.payment_status !== 'paid'
    try {
      if (!paid && r.payment_status === 'partial' && !window.confirm('Faktura ma wpłaty częściowe. Usunąć wszystkie ręcznie dodane wpłaty?')) return
      const res = await api<{ invoice: { payment_status: string; paid_amount: number } | null }>('/api/invoicing/payments/mark', {
        method: 'POST',
        body: JSON.stringify({ source: r.source ?? 'app', id: r.id, paid }),
      })
      const ps = res.invoice?.payment_status ?? (paid ? 'paid' : 'unpaid')
      setRows(prev =>
        prev.map(x =>
          x.id === r.id && x.source === r.source ? { ...x, payment_status: ps, paid_amount: res.invoice?.paid_amount ?? x.paid_amount } : x,
        ),
      )
      toast.success(paid ? 'Oznaczono jako zapłaconą' : 'Oznaczono jako niezapłaconą')
      if (unpaid && paid) setRows(prev => prev.filter(x => !(x.id === r.id && x.source === r.source)))
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  const today = new Date().toLocaleDateString('sv-SE')
  const waiting = rows
    .map(r => ({ r, d: ksefDeadlineInfo(r, today) }))
    .filter((x): x is { r: SalesInvoiceListRow; d: NonNullable<ReturnType<typeof ksefDeadlineInfo>> } => !!x.d)
  const overdueCount = waiting.filter(x => x.d.overdue).length

  const sendSelected = () => sendInvoices([...selected].slice(0, 25))
  const sendInvoices = async (ids: string[]) => {
    if (!ids.length) return
    if (!window.confirm(`Wysłać ${ids.length === 1 ? 'fakturę' : `${ids.length} faktur(y)`} do KSeF? Po przyjęciu mają moc prawną i zmienić je można już tylko korektą.`)) return
    setSending(true)
    try {
      const r = await api<{ results: { status: string; number: string | null; message?: string }[] }>('/api/invoicing/ksef/send', {
        method: 'POST',
        body: JSON.stringify({ company_id: companyId, invoice_ids: ids }),
      })
      const ok = r.results.filter(x => x.status === 'accepted').length
      const proc = r.results.filter(x => x.status === 'processing').length
      const bad = r.results.filter(x => x.status === 'rejected' || x.status === 'error')
      if (ok) toast.success(`Przyjęte w KSeF: ${ok}`)
      if (proc) toast.info(`KSeF jeszcze sprawdza: ${proc}. Status sprawdzisz na stronie faktury.`)
      for (const b of bad) toast.error(`${b.number ?? 'faktura'}: ${b.message ?? 'błąd'}`)
      setSelected(prev => new Set([...prev].filter(id => !ids.includes(id))))
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setSending(false)
      await load()
    }
  }

  return (
    <div className="space-y-4">
      <ListHero>
        <ListHeader
          title="Faktury sprzedaży"
          icon={FileText}
          subtitle="Wystawione w aplikacji i pobrane z KSeF"
          actions={
            <>
            {selected.size > 0 && (
              <Button variant="secondary" size="sm" onClick={sendSelected} disabled={sending}>
                {sending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <CloudUpload className="mr-2 h-4 w-4" />}
                Wyślij do KSeF ({selected.size})
              </Button>
            )}
            {recurringOn && (
              <Button variant="outline" size="sm" asChild>
                <Link href="/invoices/recurring">
                  <Repeat className="mr-2 h-4 w-4" /> Cykliczne
                </Link>
              </Button>
            )}
            <Button variant="outline" size="sm" asChild>
              <Link href="/invoices/bank">
                <Landmark className="mr-2 h-4 w-4" /> Wyciąg bankowy
              </Link>
            </Button>
            <Button variant="outline" size="sm" asChild>
              <Link href="/invoices/vat">
                <FileSpreadsheet className="mr-2 h-4 w-4" /> VAT i JPK
              </Link>
            </Button>
            <Button variant="outline" size="sm" asChild>
              <Link href="/settings/invoices">
                <Settings className="mr-2 h-4 w-4" /> Ustawienia faktur
              </Link>
            </Button>
            <Button size="sm" asChild>
              <Link href="/invoices/new">
                <Plus className="mr-2 h-4 w-4" /> Nowa faktura
              </Link>
            </Button>
                    </>
          }
        />

        <div className="flex flex-wrap items-center gap-2">
          <MonthPicker value={month} onChange={setMonth} />
          <UnpaidToggle value={unpaid} onChange={setUnpaid} />
          {projectsOn && (
            <FilterToggle value={noProject} onChange={setNoProject}>
              Bez projektu
            </FilterToggle>
          )}
        </div>

        <CollapsibleStats
          storageKey="sales"
          summary={`${stats.count} faktur${cash.count ? ' + kasa' : ''} · ${money(stats.net + cash.net, 'PLN')} netto · do zapłaty ${money(stats.due, 'PLN')}`}
        >
          <StatGrid>
            <StatCard
              label="Faktury"
              value={String(stats.count)}
              hint={[stats.drafts ? `+ ${stats.drafts} szkic(e)` : null, cash.count ? `kasa: ${cash.receipts ? `${cash.receipts} paragonów` : `${cash.count} raport(y)`}` : null].filter(Boolean).join(' · ') || undefined}
            />
            <StatCard
              label="Sprzedaż netto"
              value={money(Math.round((stats.net + cash.net) * 100) / 100, 'PLN')}
              hint={cash.count ? `w tym z kasy ${money(cash.net, 'PLN')}` : `brutto ${money(stats.gross, 'PLN')}`}
            />
            <StatCard label="VAT należny" value={money(Math.round((stats.vat + cash.vat) * 100) / 100, 'PLN')} hint={cash.count ? `w tym z kasy ${money(cash.vat, 'PLN')}` : undefined} />
            <StatCard
              label="Do zapłaty"
              value={money(stats.due, 'PLN')}
              hint={stats.overdueCount ? `po terminie: ${money(stats.overdue, 'PLN')} (${stats.overdueCount})` : 'nic po terminie'}
              danger={stats.overdueCount > 0}
            />
          </StatGrid>
          {stats.converted > 0 && (
            <p className="text-xs text-muted-foreground">
              Faktury w walutach obcych ({stats.converted}) są w sumach przeliczone na PLN po średnim kursie NBP z ostatniego dnia roboczego przed datą wystawienia.
            </p>
          )}
          {stats.foreign > 0 && (
            <p className="text-xs text-muted-foreground">Bez przeliczenia (brak kursu): {stats.foreign} faktur w innych walutach.</p>
          )}
        </CollapsibleStats>

        {cashOn && <CashSalesPanel companyId={companyId} month={month} onTotals={setCash} />}
      </ListHero>

      {waiting.length > 0 && (
        <div
          className={`flex flex-col gap-2 rounded-lg border p-3 text-sm sm:flex-row sm:items-center sm:justify-between ${
            overdueCount ? 'border-destructive/40 bg-destructive/5' : 'border-amber-500/40 bg-amber-500/10'
          }`}
        >
          <span className="flex items-start gap-2">
            <AlertTriangle className={`mt-0.5 h-4 w-4 shrink-0 ${overdueCount ? 'text-destructive' : 'text-amber-600'}`} />
            <span>
              <b>Faktury poza KSeF: {waiting.length}</b>
              {overdueCount ? `, w tym po terminie: ${overdueCount}` : ''}. Fakturę wystawioną poza KSeF (tryb offline) trzeba wysłać do KSeF
              najpóźniej następnego dnia roboczego po dacie wystawienia.
            </span>
          </span>
          <Button
            size="sm"
            variant={overdueCount ? 'destructive' : 'default'}
            className="shrink-0"
            disabled={sending}
            onClick={() => sendInvoices(waiting.filter(x => sendable(x.r)).map(x => x.r.id).slice(0, 25))}
          >
            <CloudUpload className="mr-2 h-4 w-4" /> Wyślij wszystkie do KSeF
          </Button>
        </div>
      )}

      <div className="flex flex-col gap-2 sm:flex-row">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input ref={searchInput} type="search" className="pl-9" placeholder="Szukaj: nabywca, NIP, numer, nr KSeF" value={qText} onChange={e => setQ(e.target.value)} />
        </div>
        <Select value={status} onValueChange={setStatus}>
          <SelectTrigger className="sm:w-[160px]">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">wszystkie</SelectItem>
            <SelectItem value="draft">szkice</SelectItem>
            <SelectItem value="issued">wystawione</SelectItem>
            <SelectItem value="cancelled">anulowane</SelectItem>
          </SelectContent>
        </Select>
        <Select value={ksef} onValueChange={setKsef}>
          <SelectTrigger className="sm:w-[180px]">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">KSeF: wszystkie</SelectItem>
            {Object.entries(KSEF_STATUS).map(([k, v]) => (
              <SelectItem key={k} value={k}>
                KSeF: {v.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {error ? (
        <div className="rounded-lg border border-destructive/40 bg-destructive/5 p-4 text-sm text-destructive">{error}</div>
      ) : loading && rows.length === 0 ? (
        <div className="flex items-center gap-2 text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" /> Wczytywanie…
        </div>
      ) : rows.length === 0 ? (
        <div className="rounded-lg border border-dashed p-10 text-center">
          <FileText className="mx-auto h-8 w-8 text-muted-foreground" />
          <p className="mt-2 font-medium">{month !== 'all' || unpaid || noProject ? 'Brak faktur dla wybranych filtrów' : 'Brak faktur'}</p>
          <p className="text-sm text-muted-foreground">
            Wystaw fakturę przyciskiem „Nowa faktura”. Faktury sprzedaży pobrane z KSeF też pojawią się tutaj.
          </p>
        </div>
      ) : (
        <div className="@container overflow-hidden rounded-lg border">
          <Table className="[&_td]:px-2 [&_th]:px-2 @min-[76rem]:[&_td]:px-3 @min-[76rem]:[&_th]:px-3">
            <TableHeader>
              <TableRow>
                <TableHead className="w-8">
                  <Checkbox
                    aria-label="Zaznacz do wysyłki"
                    checked={rows.some(sendable) && rows.filter(sendable).every(r => selected.has(r.id))}
                    onCheckedChange={v => setSelected(v ? new Set(rows.filter(sendable).map(r => r.id)) : new Set())}
                  />
                </TableHead>
                <TableHead>Numer</TableHead>
                <TableHead className="hidden @min-[76rem]:table-cell">Data</TableHead>
                <TableHead>Nabywca</TableHead>
                <TableHead className="hidden text-right @min-[76rem]:table-cell">Netto</TableHead>
                <TableHead className="hidden text-right @min-[76rem]:table-cell">VAT</TableHead>
                <TableHead className="text-right">
                  <span className="@min-[76rem]:hidden">Brutto / netto</span>
                  <span className="hidden @min-[76rem]:inline">Brutto</span>
                </TableHead>
                {projectsOn && <TableHead>Projekt</TableHead>}
                <TableHead>Płatność</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="w-10" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map(r => {
                const ks = ksefStatusOf(r)
                const href =
                  r.source === 'ksef'
                    ? `/ksef/${r.id}`
                    : r.source === 'archive'
                      ? `/invoices?tab=archive&q=${encodeURIComponent(r.number ?? '')}`
                      : `/invoices/sales/${r.id}`
                const stop = (e: React.SyntheticEvent) => e.stopPropagation()
                const author = authorshipShort(r)
                return (
                  <TableRow
                    key={`${r.source}-${r.id}`}
                    className={`cursor-pointer ${r.status === 'cancelled' ? 'opacity-50' : ''}`}
                    onClick={() => router.push(href)}
                  >
                    <TableCell onClick={stop}>
                      {sendable(r) && (
                        <Checkbox checked={selected.has(r.id)} onCheckedChange={v => toggle(r.id, !!v)} aria-label="Zaznacz" />
                      )}
                    </TableCell>
                    <TableCell className="max-w-[10rem] font-medium @min-[76rem]:max-w-[14rem]">
                      <Link href={href} onClick={stop} className="block truncate hover:underline" title={r.number ?? undefined}>
                        {r.number ?? 'szkic'}
                      </Link>
                      <div className="mt-0.5 flex flex-wrap items-center gap-1">
                        <span className="text-xs font-normal text-muted-foreground @min-[76rem]:hidden">{fmtDate(r.issue_date)}</span>
                          {r.source === 'ksef' && (
                            <Badge variant="outline" className="px-1.5 py-0 text-[10px]" title="Wystawiona poza aplikacją, pobrana z KSeF">
                              z KSeF
                            </Badge>
                          )}
                          {r.source === 'archive' && (
                            <Badge
                              variant="outline"
                              className="border-violet-500/50 px-1.5 py-0 text-[10px] text-violet-700 dark:text-violet-400"
                              title="Przeniesiona z poprzedniego programu (import)"
                            >
                              import
                            </Badge>
                          )}
                          {r.outside_app && (
                            <Badge
                              variant="outline"
                              className="border-amber-500/50 px-1.5 py-0 text-[10px] text-amber-700 dark:text-amber-400"
                              title="Fakturujesz tylko w MiSKA, a ta faktura została wystawiona w innym programie"
                            >
                              spoza MiSKA
                            </Badge>
                          )}
                          <ApprovalBadge status={r.approval_status} step={r.approval_step} />
                          <CommentCount counts={(r.source === 'ksef' ? ksefComments : saleComments)[r.id]} />
                          {KIND_BADGE[r.kind] && (
                            <Badge variant="secondary" className="px-1.5 py-0 text-[10px]">
                              {KIND_BADGE[r.kind]}
                            </Badge>
                          )}
                      </div>
                      {author && (r.source ?? 'app') === 'app' && (
                        <div
                          className="mt-0.5 truncate text-[11px] font-normal text-muted-foreground"
                          title={`Utworzył(a): ${author}`}
                        >
                          {author}
                        </div>
                      )}
                    </TableCell>
                    <TableCell className="hidden whitespace-nowrap @min-[76rem]:table-cell">{fmtDate(r.issue_date)}</TableCell>
                    <TableCell className="max-w-[10rem] text-sm @min-[76rem]:max-w-[16rem]">
                      <div className="truncate" title={r.buyer_name ?? undefined}>{r.buyer_name}</div>
                      <div className="text-muted-foreground">{r.buyer_nip ?? r.buyer_tax_id ?? ''}</div>
                    </TableCell>
                    <TableCell className="hidden whitespace-nowrap text-right @min-[76rem]:table-cell">{money(r.net_total, r.currency)}</TableCell>
                    <TableCell className="hidden whitespace-nowrap text-right @min-[76rem]:table-cell">{money(r.vat_total, r.currency)}</TableCell>
                    <TableCell className="whitespace-nowrap text-right">
                      <div className="font-bold">{money(r.gross_total, r.currency)}</div>
                      <div className="text-xs text-muted-foreground @min-[76rem]:hidden">netto {money(r.net_total, r.currency)}</div>
                      {(r.currency || 'PLN') !== 'PLN' && r.gross_pln != null && (
                        <div className="text-xs text-muted-foreground" title="Po średnim kursie NBP z dnia roboczego przed wystawieniem">
                          ≈ {money(Number(r.gross_pln), 'PLN')}
                        </div>
                      )}
                    </TableCell>
                    {projectsOn && (
                    <TableCell onClick={stop} className="w-[9rem] @min-[76rem]:w-[10.5rem]">
                      {r.status === 'issued' && r.kind !== 'PRO' && r.source !== 'archive' ? (
                        <div className="w-[8.5rem] @min-[76rem]:w-[10rem]">
                          <ProjectSelect
                            compact
                            projects={projects}
                            value={r.project_id ?? null}
                            onChange={pid => changeProject(r, pid)}
                            onCreate={name => createProjectFor(r, name)}
                          />
                        </div>
                      ) : (
                        <span className="text-xs text-muted-foreground">—</span>
                      )}
                    </TableCell>
                    )}
                    <TableCell onClick={stop}>
                      {r.status === 'issued' && (r.source !== 'archive' || r.payment_status) && (
                        <button
                          type="button"
                          onClick={() => togglePaid(r)}
                          title="Kliknij, aby zmienić"
                          className={`whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium transition hover:ring-2 hover:ring-current/25 ${
                            r.payment_status === 'paid'
                              ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400'
                              : r.payment_status === 'partial'
                                ? 'bg-sky-500/15 text-sky-700 dark:text-sky-400'
                                : 'bg-amber-500/15 text-amber-700 dark:text-amber-400'
                          }`}
                        >
                          {r.payment_status === 'paid' ? 'zapłacona' : r.payment_status === 'partial' ? 'częściowo' : 'do zapłaty'}
                        </button>
                      )}
                      {r.status === 'issued' && r.payment_status && r.payment_status !== 'paid' && <DueInfo row={r} />}
                    </TableCell>
                    <TableCell>
                      {r.source === 'archive' && !r.ksef_number ? (
                        <Badge variant="outline" title="Faktura sprzed KSeF, przeniesiona z poprzedniego programu">
                          sprzed KSeF
                        </Badge>
                      ) : r.status === 'issued' && r.kind !== 'PRO' ? (
                        <Badge
                          variant={ks.tone === 'bad' ? 'destructive' : ks.tone === 'ok' ? 'default' : 'secondary'}
                          title={r.ksef_error ?? undefined}
                        >
                          {r.ksef_status === 'accepted' ? 'w KSeF' : ks.label}
                        </Badge>
                      ) : (
                        <Badge variant="outline">{INVOICE_STATUS[r.status]}</Badge>
                      )}
                      {(() => {
                        const d = ksefDeadlineInfo(r, today)
                        if (!d) return null
                        return (
                          <span
                            className={`mt-1 block text-xs ${d.overdue ? 'font-medium text-destructive' : d.daysLeft === 0 ? 'text-amber-700 dark:text-amber-400' : 'text-muted-foreground'}`}
                            title="Termin wysłania do KSeF faktury wystawionej poza KSeF: następny dzień roboczy po dacie wystawienia"
                          >
                            {d.overdue ? `po terminie KSeF (${shortDate(d.deadline)})` : d.daysLeft === 0 ? 'KSeF: termin dziś' : `KSeF do ${shortDate(d.deadline)}`}
                          </span>
                        )
                      })()}
                    </TableCell>
                    <TableCell onClick={stop} className="whitespace-nowrap text-right">
                      <SalesInvoiceRowMenu
                        row={r}
                        href={href}
                        onTogglePaid={() => togglePaid(r)}
                        onSendKsef={sendable(r) ? () => sendInvoices([r.id]) : undefined}
                        onRemove={deletable(r) ? () => remove(r) : undefined}
                        onChanged={load}
                      />
                    </TableCell>
                  </TableRow>
                )
              })}
            </TableBody>
          </Table>
        </div>
      )}
    </div>
  )
}

/** Termin płatności: ile dni zostało albo minęło, i kwota do zapłaty przy wpłatach częściowych. */
function DueInfo({ row }: { row: SalesInvoiceListRow }) {
  const left = Math.round((Number(row.gross_total) - Number(row.paid_amount ?? 0)) * 100) / 100
  let days: number | null = null
  if (row.due_date) {
    const today = new Date()
    const t = Date.UTC(today.getFullYear(), today.getMonth(), today.getDate())
    const [y, m, d] = row.due_date.split('-').map(Number)
    days = Math.round((Date.UTC(y, m - 1, d) - t) / 86400000)
  }
  return (
    <div className="mt-1 whitespace-nowrap text-xs">
      {days !== null && (
        <span className={days < 0 ? 'font-medium text-destructive' : days <= 3 ? 'text-amber-700 dark:text-amber-400' : 'text-muted-foreground'}>
          {days < 0 ? `${-days} dni po terminie` : days === 0 ? 'termin dziś' : `za ${days} dni`}
        </span>
      )}
      {row.payment_status === 'partial' && (
        <span className="ml-1 font-medium text-red-600 dark:text-red-400">
          · zostało {left.toLocaleString('pl-PL', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
        </span>
      )}
    </div>
  )
}

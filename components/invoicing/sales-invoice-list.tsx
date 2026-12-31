'use client'

import { KSEF_ENABLED } from '@/lib/country/ua/pl-only'

import { leftToPay } from '@/lib/invoicing/due'
import { LoadOlder } from '@/components/load-older'
import { KSEF_SKIP_REASON_MIN, ksefSkipNeedsReason } from '@/lib/ksef/skip-reason'
import { APP_LOCALE } from '@/lib/country'
import { StickyXScroll } from '@/components/ui/sticky-x-scroll'

import { ApprovalBadge } from '@/components/approvals/approval-badge'
import { CommentCount, useCommentCounts } from '@/components/comments/comment-count'
import { useCallback, useEffect, useRef, useState } from 'react'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import {
  buildListSearch,
  currentSearchParams,
  innerLinkProps,
  rememberListScroll,
  rowLinkHandlers,
  SCROLL_KEY_SALES,
  useRestoreListScroll,
} from '@/lib/list-scroll'
import Link from 'next/link'
import { PAID_PILL_BASE, PAID_ROW } from '@/components/invoicing/paid-pill'
import { PaidStatusMenu } from '@/components/invoicing/paid-status-menu'
import { OffsetDialog } from '@/components/invoicing/offset-dialog'
import { settledByOffset, type OffsetInput } from '@/lib/invoicing/offset'
import { PAID_TEXTS } from '@/lib/invoicing/paid-status-texts'
import { toastWithUndo } from '@/lib/undo-toast'
import {
  AlertTriangle,
  Ban,
  ChevronDown,
  ChevronUp,
  CloudUpload,
  Eye,
  FileMinus2,
  FileSpreadsheet,
  FileText,
  Landmark,
  Loader2,
  Plus,
  Repeat,
  Search,
  Settings,
} from 'lucide-react'
import { usePageSearch } from '@/lib/page-search'
import { flashRows, newIds, SALES_CHANGED, useLiveList } from '@/lib/live-list'
import { toast } from 'sonner'
import { Checkbox } from '@/components/ui/checkbox'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { FilterToggle, MonthPicker, UnpaidToggle, currentMonth, monthRange } from './month-picker'
import { api, authorshipShort, INVOICE_STATUS, type SalesInvoiceListRow } from './api'
import { invoiceEditable } from '@/lib/invoicing/invoice-lock'
import { CorrectionLinks } from './correction-links'
import { ListHeader, ListHero } from './list-layout'
import { ProjectSelect, type ProjectChoice } from './project-select'
import { createCompanyProject } from './purchase-project-picker'
import { useModuleEnabled, useOptInModuleOn } from '@/lib/use-company-access'
import { CashSalesPanel, type CashTotals } from './cash-sales-panel'
import { SalesInvoiceRowMenu } from './sales-invoice-row-menu'
import { shortDate } from '@/lib/ksef/offline-deadline'
import { summarizeReceivables } from '@/lib/client/receivables'
import { readWorkMonth, saveWorkMonth } from '@/lib/work-month'
import { isCorrectionKind } from '@/lib/invoicing/kinds'
import { ksefDeadlineInfo } from '@/lib/ksef/offline-deadline'
import { KsefSendMissingBanner } from '@/components/ksef/ksef-access-card'
import { KSEF_STATUS } from './api'

/** Faktura już w KSeF albo w drodze — „Nie wysyłaj do KSeF” jej nie dotyczy */
const KSEF_DONE = ['queued', 'sending', 'processing', 'accepted']
const KIND_BADGE: Record<string, string> = { KOR: 'korekta', ZAL: 'zaliczkowa', ROZ: 'końcowa', PRO: 'proforma' }
const fmtDate = (d: string | null) => (d ? new Date(d + 'T12:00:00').toLocaleDateString(APP_LOCALE) : '—')

const money = (v: number, c: string) =>
  new Intl.NumberFormat(APP_LOCALE, { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Number(v)) + ' ' + c

/** Lista faktur wystawionych w aplikacji. */
export function SalesInvoiceList({ companyId }: { companyId: string }) {
  // Filtry w adresie: powrót z faktury (i link w nowej karcie) zachowuje miesiąc, status i szukanie
  const pathname = usePathname()
  const searchParams = currentSearchParams(useSearchParams(), pathname)
  const initial = useRef({
    q: searchParams.get('q') ?? '',
    status: searchParams.get('st') || 'all',
    ksef: searchParams.get('ksef') || 'all',
    month: searchParams.get('m'),
    unpaid: searchParams.get('unpaid') === '1',
    overdue: searchParams.get('po_terminie') === '1',
  }).current
  const [rows, setRows] = useState<SalesInvoiceListRow[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  // Pole „Szukaj” połączone z lupą w górnym pasku; zapytanie idzie po 300 ms bez pisania
  const searchInput = useRef<HTMLInputElement>(null)
  const [qText, setQ, q] = usePageSearch(
    'Szukaj: nabywca, NIP, numer',
    () => {
      searchInput.current?.scrollIntoView({ block: 'center', behavior: 'smooth' })
      searchInput.current?.focus({ preventScroll: true })
    },
    initial.q,
  )
  const loadSeq = useRef(0)
  const [status, setStatus] = useState(initial.status)
  const [ksef, setKsef] = useState(initial.ksef)
  const [month, setMonth] = useState(initial.month ?? currentMonth())
  const [unpaidOnly, setUnpaid] = useState(initial.unpaid)
  // „Po terminie”: te same faktury, które liczy „Klienci zalegają” na Panelu klienta
  const [overdueOnly, setOverdueOnly] = useState(initial.overdue)
  const unpaid = unpaidOnly || overdueOnly
  // Sprzedaż z kasy fiskalnej w wybranym miesiącu (wliczana do sprzedaży netto i VAT)
  const [, setCash] = useState<CashTotals>({ count: 0, receipts: 0, net: 0, vat: 0, gross: 0 })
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

  // „Wczytaj starsze”: limit rośnie dla bieżących filtrów; zmiana filtra wraca do 1000 najnowszych
  const [hasMore, setHasMore] = useState(false)
  const [more, setMore] = useState({ view: '', limit: 1000 })
  const view = [companyId, status, ksef, q, month, unpaid, overdueOnly, noProject].join('|')
  const limit = more.view === view ? more.limit : 1000
  const load = useCallback(
    async (silent = false) => {
      const seq = ++loadSeq.current
      // Ciche odświeżenie (w tle) bez „Ładowanie…” i bez komunikatu o błędzie
      if (!silent) {
        setLoading(true)
        setError(null)
      }
      try {
        const p = new URLSearchParams({ company_id: companyId, status, ksef, include_ksef: '1' })
        if (q) p.set('q', q)
        const range = monthRange(month)
        if (range) {
          p.set('from', range.from)
          p.set('to', range.to)
        }
        if (unpaid) p.set('payment', 'unpaid')
        p.set('limit', String(limit))
        const r = await api<{ invoices: SalesInvoiceListRow[]; more?: boolean }>(`/api/invoicing/invoices?${p}`)
        // Odpowiedź starszego zapytania nie nadpisuje nowszej
        if (seq !== loadSeq.current) return
        const late =
          overdueOnly &&
          new Set(
            summarizeReceivables(r.invoices, new Date().toLocaleDateString('sv-SE'))
              .items.filter(i => i.overdue)
              .map(i => `${i.source}-${i.id}`),
          )
        // Filtr przy wczytaniu: przypisana faktura zostaje na liście do odświeżenia
        const next = r.invoices.filter(
          x =>
            (!late || late.has(`${x.source ?? 'app'}-${x.id}`)) &&
            (!(noProject && projectsOn) || (!x.project_id && x.kind !== 'PRO')),
        )
        if (silent && rowsRef.current.length) {
          const fresh = newIds(
            rowsRef.current.map(x => `${x.source}-${x.id}`),
            next.map(x => `${x.source}-${x.id}`),
          )
          if (fresh.length) flashRows(fresh)
        }
        setRows(next)
        setHasMore(!!r.more)
      } catch (e) {
        if (!silent && seq === loadSeq.current) setError((e as Error).message)
      } finally {
        if (seq === loadSeq.current) setLoading(false)
      }
    },
    [companyId, status, ksef, q, month, unpaid, overdueOnly, noProject, projectsOn, limit],
  )

  useEffect(() => {
    if (new URLSearchParams(window.location.search).get('bez_projektu') === '1') {
      setNoProject(true)
      setMonth('all')
      return
    }
    // Bez miesiąca w adresie: wspólny miesiąc pracy (wybrany na Panelu klienta albo w Zakupach)
    const saved = initial.month ? null : readWorkMonth()
    if (saved) setMonth(saved)
  }, [initial.month])

  useEffect(() => {
    const t = setTimeout(() => load(), 250)
    return () => clearTimeout(t)
  }, [load])

  // Lista na bieżąco (lib/live-list.ts): zatwierdzona sprzedaż ze zdjęcia → jej miesiąc, odświeżenie
  // i podświetlenie wiersza; w tle ciche odświeżanie co minutę i po powrocie na kartę przeglądarki.
  const rowsRef = useRef<SalesInvoiceListRow[]>([])
  rowsRef.current = rows
  const pendingFlash = useRef<string[]>([])
  useEffect(() => {
    if (!pendingFlash.current.length) return
    const ids = pendingFlash.current
    if (!ids.some(id => rows.some(x => `${x.source}-${x.id}` === id))) return
    pendingFlash.current = []
    flashRows(ids, { scroll: true })
  }, [rows])
  useLiveList({
    event: SALES_CHANGED,
    refresh: silent => load(silent),
    onChanged: d => {
      pendingFlash.current = d.ids ?? []
      if (d.month && month !== 'all' && month !== d.month && !noProject) setMonth(d.month)
      else load()
    },
  })

  // Zapis filtrów w adresie (bez nowego wpisu w historii)
  const listSearch = buildListSearch(
    searchParams,
    'sales',
    [
      ['m', !noProject && month !== currentMonth() && month],
      ['unpaid', unpaidOnly && '1'],
      ['po_terminie', overdueOnly && '1'],
      ['st', status !== 'all' && status],
      ['ksef', ksef !== 'all' && ksef],
      ['q', q],
      ['bez_projektu', noProject && '1'],
    ],
    pathname,
  )
  const listHref = listSearch ? `${pathname}?${listSearch}` : pathname
  useEffect(() => {
    if (listHref !== `${pathname}${window.location.search}`)
      window.history.replaceState(window.history.state, '', listHref)
  }, [listHref, pathname])
  // Po powrocie z faktury: przewiń do wiersza, z którego ją otwarto
  const scrollKey = SCROLL_KEY_SALES
  useRestoreListScroll(scrollKey, !loading && rows.length > 0)

  const sendable = (r: SalesInvoiceListRow) =>
    KSEF_ENABLED &&
    (r.source ?? 'app') === 'app' &&
    r.status === 'issued' &&
    r.kind !== 'PRO' &&
    !r.oss_country &&
    ['not_sent', 'rejected', 'error'].includes(r.ksef_status)
  const toggle = (id: string, on: boolean) =>
    setSelected(prev => {
      const n = new Set(prev)
      if (on) n.add(id)
      else n.delete(id)
      return n
    })

  const deletable = (r: SalesInvoiceListRow) => (r.source ?? 'app') === 'app' && invoiceEditable(r)
  const remove = async (r: SalesInvoiceListRow) => {
    const msg =
      r.status === 'draft'
        ? 'Usunąć szkic?'
        : `Видалити рахунок ${r.number ?? ''}? Він зникне повністю. Якщо це останній номер, наступний рахунок отримає той самий номер.`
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

  /** Zmiana statusu płatności z listy (menu przy znaczku albo menu wiersza); po zmianie powiadomienie z „Cofnij”. */
  const setPaid = async (r: SalesInvoiceListRow, paid: boolean) => {
    const ref = { source: r.source ?? 'app', id: r.id }
    type MarkRes = { invoice: { payment_status: string; paid_amount: number } | null; undo?: unknown }
    const apply = (res: MarkRes, fallback: string) =>
      setRows(prev =>
        prev.map(x =>
          x.id === r.id && x.source === r.source
            ? {
                ...x,
                payment_status: res.invoice?.payment_status ?? fallback,
                paid_amount: res.invoice?.paid_amount ?? x.paid_amount,
              }
            : x,
        ),
      )
    try {
      const res = await api<MarkRes>('/api/invoicing/payments/mark', {
        method: 'POST',
        body: JSON.stringify({ ...ref, paid }),
      })
      apply(res, paid ? 'paid' : 'unpaid')
      if (unpaid && paid) setRows(prev => prev.filter(x => !(x.id === r.id && x.source === r.source)))
      const label = r.number ?? PAID_TEXTS.invoice
      toastWithUndo(paid ? PAID_TEXTS.markedPaid(label) : PAID_TEXTS.markedUnpaid(label), async () => {
        const back = await api<MarkRes>('/api/invoicing/payments/mark', {
          method: 'POST',
          body: JSON.stringify({ ...ref, undo: res.undo ?? {} }),
        })
        if (unpaid && paid) await load()
        else apply(back, r.payment_status ?? 'unpaid')
      })
    } catch (e) {
      toast.error((e as Error).message)
    }
  }
  const togglePaid = (r: SalesInvoiceListRow) => setPaid(r, r.payment_status !== 'paid')

  /** „Rozliczona kompensatą / potrąceniem…”: wpłata-kompensata z kwotą, datą i dokumentem; potem „Cofnij”. */
  const [offsetFor, setOffsetFor] = useState<SalesInvoiceListRow | null>(null)
  const saveOffset = async (r: SalesInvoiceListRow, input: OffsetInput) => {
    const ref = { source: r.source ?? 'app', id: r.id }
    type MarkRes = {
      invoice: { payment_status: string; paid_amount: number; offset_amount?: number } | null
      undo?: unknown
    }
    const apply = (res: MarkRes) =>
      setRows(prev =>
        prev.map(x =>
          x.id === r.id && x.source === r.source
            ? {
                ...x,
                payment_status: res.invoice?.payment_status ?? x.payment_status,
                paid_amount: res.invoice?.paid_amount ?? x.paid_amount,
                offset_amount: res.invoice?.offset_amount ?? x.offset_amount,
              }
            : x,
        ),
      )
    try {
      const res = await api<MarkRes>('/api/invoicing/payments/mark', {
        method: 'POST',
        body: JSON.stringify({ ...ref, offset: input }),
      })
      const full = res.invoice?.payment_status === 'paid'
      if (unpaid && full) setRows(prev => prev.filter(x => !(x.id === r.id && x.source === r.source)))
      else apply(res)
      const label = r.number ?? PAID_TEXTS.invoice
      toastWithUndo(full ? PAID_TEXTS.markedOffset(label) : PAID_TEXTS.markedOffsetPart(label), async () => {
        const back = await api<MarkRes>('/api/invoicing/payments/mark', {
          method: 'POST',
          body: JSON.stringify({ ...ref, undo: res.undo ?? {} }),
        })
        if (unpaid && full) await load()
        else apply(back)
      })
    } catch (e) {
      toast.error((e as Error).message)
      throw e
    }
  }

  const today = new Date().toLocaleDateString('sv-SE')
  const waiting = rows
    .map(r => ({ r, d: KSEF_ENABLED ? ksefDeadlineInfo(r, today) : null }))
    .filter((x): x is { r: SalesInvoiceListRow; d: NonNullable<ReturnType<typeof ksefDeadlineInfo>> } => !!x.d)
  const overdueCount = waiting.filter(x => x.d.overdue).length

  /** „Nie wysyłaj do KSeF” (skip=true) albo cofnięcie (skip=false); po pominięciu toast z „Cofnij”. */
  const setKsefSkip = async (r: SalesInvoiceListRow, skip: boolean) => {
    let reason: string | null = null
    if (skip) {
      // od 2027 KSeF obowiązuje wszystkich – pominięcie faktury tylko z powodem
      const needs = ksefSkipNeedsReason(r.issue_date, !r.buyer_nip && !r.buyer_tax_id)
      reason = window.prompt(
        `Nie wysyłać faktury ${r.number ?? ''} do KSeF? Zniknie z paska „Faktury poza KSeF” i z wysyłki zbiorczej (np. faktura archiwalna z innego programu, której nie da się już wysłać). Można to cofnąć w menu „⋯” faktury.\n\n` +
          (needs
            ? 'Od 1 stycznia 2027 faktury dla firm wystawia się w KSeF. Podaj powód (wymagany), np. wyjątek z art. 106ga ust. 2 ustawy o VAT albo faktura archiwalna:'
            : 'Powód (opcjonalnie):'),
        '',
      )
      if (reason === null) return
      if (needs && reason.trim().length < KSEF_SKIP_REASON_MIN) {
        toast.error('Podaj powód, dla którego ta faktura nie trafi do KSeF.')
        return
      }
    }
    try {
      await api(`/api/invoicing/invoices/${r.id}/ksef-skip`, {
        method: 'POST',
        body: JSON.stringify({ skip, reason }),
      })
      const at = skip ? new Date().toISOString() : null
      setRows(prev =>
        prev.map(x => (x.id === r.id && (x.source ?? 'app') === 'app' ? { ...x, ksef_skipped_at: at } : x)),
      )
      setSelected(prev => {
        const n = new Set(prev)
        n.delete(r.id)
        return n
      })
      if (skip)
        toast.success(`${r.number ?? 'Faktura'}: nie będzie wysyłana do KSeF`, {
          action: { label: 'Cofnij', onClick: () => void setKsefSkip(r, false) },
        })
      else toast.success(`${r.number ?? 'Faktura'}: znowu czeka na wysyłkę do KSeF`)
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  const sendSelected = () => sendInvoices([...selected].slice(0, 25))
  const sendInvoices = async (ids: string[]) => {
    if (!ids.length) return
    if (
      !window.confirm(
        `Wysłać ${ids.length === 1 ? 'fakturę' : `${ids.length} faktur(y)`} do KSeF? Po przyjęciu mają moc prawną i zmienić je można już tylko korektą.`,
      )
    )
      return
    setSending(true)
    try {
      const r = await api<{ results: { status: string; number: string | null; message?: string }[] }>(
        '/api/invoicing/ksef/send',
        {
          method: 'POST',
          body: JSON.stringify({ company_id: companyId, invoice_ids: ids }),
        },
      )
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
          subtitle={
            KSEF_ENABLED
              ? 'Wystawione w aplikacji i pobrane z KSeF'
              : 'Виставлені в програмі та перенесені з іншої програми'
          }
          actions={
            <>
              {recurringOn && (
                <Button variant="outline" size="sm" asChild>
                  <Link href="/invoices/recurring">
                    <Repeat className="mr-2 h-4 w-4" /> Cykliczne
                  </Link>
                </Button>
              )}
              <Button variant="outline" size="sm" asChild>
                <Link href="/invoices/noty">
                  <FileMinus2 className="mr-2 h-4 w-4" /> Noty
                </Link>
              </Button>
              <Button variant="outline" size="sm" asChild>
                <Link href="/invoices/bank">
                  <Landmark className="mr-2 h-4 w-4" /> Wyciąg bankowy
                </Link>
              </Button>
              <Button variant="outline" size="sm" asChild>
                <Link href="/invoices/vat">
                  <FileSpreadsheet className="mr-2 h-4 w-4" /> Реєстр ПДВ
                </Link>
              </Button>
              <Button variant="outline" size="sm" asChild>
                <Link href="/settings/invoices">
                  <Settings className="mr-2 h-4 w-4" /> Ustawienia faktur
                </Link>
              </Button>
              <Button size="sm" asChild>
                <Link href="/invoices/new" data-tour="new-invoice">
                  <Plus className="mr-2 h-4 w-4" /> Nowa faktura
                </Link>
              </Button>
            </>
          }
        />

        <div className="flex flex-wrap items-center gap-2">
          <MonthPicker
            value={month}
            onChange={m => {
              setMonth(m)
              saveWorkMonth(m)
            }}
          />
          <UnpaidToggle value={unpaidOnly} onChange={setUnpaid} />
          <FilterToggle value={overdueOnly} onChange={setOverdueOnly} title="Niezapłacone, z terminem przed dziś">
            Po terminie
          </FilterToggle>
          {projectsOn && (
            <FilterToggle value={noProject} onChange={setNoProject}>
              Bez projektu
            </FilterToggle>
          )}
        </div>

        {cashOn && <CashSalesPanel companyId={companyId} month={month} onTotals={setCash} />}
      </ListHero>

      {KSEF_ENABLED && <KsefSendMissingBanner companyId={companyId} />}

      {waiting.length > 0 && (
        <div
          className={`flex flex-col gap-2 rounded-lg border p-3 text-sm sm:flex-row sm:items-center sm:justify-between ${
            overdueCount ? 'border-destructive/40 bg-destructive/5' : 'border-amber-500/40 bg-amber-500/10'
          }`}
        >
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <span className="flex items-start gap-2">
              <AlertTriangle
                className={`mt-0.5 h-4 w-4 shrink-0 ${overdueCount ? 'text-destructive' : 'text-amber-700 dark:text-amber-400'}`}
              />
              <span>
                <b>Faktury poza KSeF: {waiting.length}</b>
                {overdueCount ? `, w tym po terminie: ${overdueCount}` : ''}. Fakturę wystawioną poza KSeF (tryb
                offline) trzeba wysłać do KSeF najpóźniej następnego dnia roboczego po dacie wystawienia.
              </span>
            </span>
          </div>
          <Button
            size="sm"
            variant={overdueCount ? 'destructive' : 'default'}
            className="shrink-0"
            disabled={sending}
            onClick={() =>
              sendInvoices(
                waiting
                  .filter(x => sendable(x.r))
                  .map(x => x.r.id)
                  .slice(0, 25),
              )
            }
          >
            <CloudUpload className="mr-2 h-4 w-4" /> Wyślij wszystkie do KSeF
          </Button>
        </div>
      )}

      <div className="flex flex-col gap-2 sm:flex-row">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            ref={searchInput}
            type="search"
            className="pl-9"
            placeholder="Пошук: покупець, код, номер"
            value={qText}
            onChange={e => setQ(e.target.value)}
          />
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
        {KSEF_ENABLED && (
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
        )}
      </div>

      {error ? (
        <div className="rounded-lg border border-destructive/40 bg-destructive/5 p-4 text-sm text-destructive">
          {error}
        </div>
      ) : loading && rows.length === 0 ? (
        <div className="flex items-center gap-2 text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" /> Wczytywanie…
        </div>
      ) : rows.length === 0 ? (
        <div className="rounded-lg border border-dashed p-10 text-center">
          <FileText className="mx-auto h-8 w-8 text-muted-foreground" />
          <p className="mt-2 font-medium">
            {month !== 'all' || unpaid || noProject ? 'Brak faktur dla wybranych filtrów' : 'Brak faktur'}
          </p>
          <p className="text-sm text-muted-foreground">
            {KSEF_ENABLED
              ? 'Wystaw fakturę przyciskiem „Nowa faktura”. Faktury sprzedaży pobrane z KSeF też pojawią się tutaj.'
              : 'Виставте рахунок кнопкою «Новий рахунок».'}
          </p>
        </div>
      ) : (
        <div className="@container overflow-clip rounded-lg border">
          <StickyXScroll>
            <Table
              containerClassName="overflow-visible"
              className="[&_td]:px-2 [&_th]:px-2 @min-[76rem]:[&_td]:px-3 @min-[76rem]:[&_th]:px-3"
            >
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
                  const href =
                    r.source === 'ksef'
                      ? `/ksef/${r.id}?from=invoices&back=${encodeURIComponent(listHref)}`
                      : r.source === 'archive'
                        ? `/invoices?tab=archive&q=${encodeURIComponent(r.number ?? '')}`
                        : `/invoices/sales/${r.id}?back=${encodeURIComponent(listHref)}`
                  const stop = (e: React.SyntheticEvent) => e.stopPropagation()
                  const author = authorshipShort(r)
                  return (
                    <TableRow
                      key={`${r.source}-${r.id}`}
                      className={`cursor-pointer ${r.status === 'cancelled' ? 'opacity-50' : ''} ${r.status === 'issued' && r.payment_status === 'paid' ? PAID_ROW : ''}`}
                      data-row-id={`${r.source}-${r.id}`}
                      {...rowLinkHandlers(href, () => {
                        rememberListScroll(scrollKey, `${r.source}-${r.id}`)
                        router.push(href)
                      })}
                    >
                      <TableCell onClick={stop}>
                        {sendable(r) && (
                          <Checkbox
                            checked={selected.has(r.id)}
                            onCheckedChange={v => toggle(r.id, !!v)}
                            aria-label="Zaznacz"
                          />
                        )}
                      </TableCell>
                      <TableCell className="max-w-[10rem] font-medium @min-[76rem]:max-w-[14rem]">
                        <a
                          href={href}
                          {...innerLinkProps}
                          className="block truncate hover:underline"
                          title={r.number ?? undefined}
                        >
                          {r.number ?? 'szkic'}
                        </a>
                        <div className="mt-0.5 flex flex-wrap items-center gap-1">
                          <span className="text-xs font-normal text-muted-foreground @min-[76rem]:hidden">
                            {fmtDate(r.issue_date)}
                          </span>
                          {r.source === 'ksef' && (
                            <Badge
                              variant="outline"
                              className="px-1.5 py-0 text-[10px]"
                              title="Wystawiona poza aplikacją, pobrana z KSeF"
                            >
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
                              title="Fakturujesz tylko w MiSKa, a ta faktura została wystawiona w innym programie"
                            >
                              spoza MiSKa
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
                        <CorrectionLinks info={r} back={listHref} className="mt-0.5" />
                        {author && (r.source ?? 'app') === 'app' && (
                          <div
                            className="mt-0.5 truncate text-[11px] font-normal text-muted-foreground"
                            title={`Utworzył(a): ${author}`}
                          >
                            {author}
                          </div>
                        )}
                      </TableCell>
                      <TableCell className="hidden whitespace-nowrap @min-[76rem]:table-cell">
                        {fmtDate(r.issue_date)}
                      </TableCell>
                      <TableCell className="max-w-[10rem] text-sm @min-[76rem]:max-w-[16rem]">
                        <div className="truncate" title={r.buyer_name ?? undefined}>
                          {r.buyer_name}
                        </div>
                        <div className="text-muted-foreground">{r.buyer_nip ?? r.buyer_tax_id ?? ''}</div>
                      </TableCell>
                      <TableCell className="hidden whitespace-nowrap text-right @min-[76rem]:table-cell">
                        {money(r.net_total, r.currency)}
                      </TableCell>
                      <TableCell className="hidden whitespace-nowrap text-right @min-[76rem]:table-cell">
                        {money(r.vat_total, r.currency)}
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-right">
                        <div className="font-bold">{money(r.gross_total, r.currency)}</div>
                        <div className="text-xs text-muted-foreground @min-[76rem]:hidden">
                          netto {money(r.net_total, r.currency)}
                        </div>
                        {(r.currency || 'UAH') !== 'UAH' && r.gross_pln != null && (
                          <div
                            className="text-xs text-muted-foreground"
                            title="Po średnim kursie NBP z dnia roboczego przed wystawieniem"
                          >
                            ≈ {money(Number(r.gross_pln), 'UAH')}
                          </div>
                        )}
                        {(r.currency || 'UAH') !== 'UAH' && r.gross_pln == null && (
                          <div
                            className="text-xs text-amber-700 dark:text-amber-400"
                            title="Pobierz kurs NBP w fakturze"
                          >
                            kurs nieustalony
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
                        {r.status === 'issued' && r.corrected_to_zero && (
                          <span
                            className={`${PAID_PILL_BASE} bg-muted text-muted-foreground`}
                            title="Faktura i jej korekta dają razem 0 – nie ma nic do zapłaty"
                          >
                            {isCorrectionKind(r.kind) ? 'rozliczona z fakturą' : 'skorygowana do zera'}
                          </span>
                        )}
                        {r.status === 'issued' &&
                          !r.corrected_to_zero &&
                          (r.source !== 'archive' || r.payment_status) && (
                            <PaidStatusMenu
                              status={r.payment_status}
                              onSetPaid={paid => void setPaid(r, paid)}
                              onOffset={() => setOffsetFor(r)}
                              offsetAmount={r.offset_amount}
                              paidAmount={r.paid_amount}
                            />
                          )}
                        {r.status === 'issued' &&
                          !!r.offset_amount &&
                          r.offset_amount > 0.005 &&
                          !settledByOffset(r.payment_status, r.offset_amount, r.paid_amount) && (
                            <div className="mt-0.5 whitespace-nowrap text-[11px] text-violet-700 dark:text-violet-400">
                              {PAID_TEXTS.offsetPart(
                                r.offset_amount.toLocaleString(PAID_TEXTS.locale, {
                                  minimumFractionDigits: 2,
                                  maximumFractionDigits: 2,
                                }),
                              )}
                            </div>
                          )}
                        {!r.corrected_to_zero && r.gross_after_corrections != null && (
                          <div className="mt-0.5 whitespace-nowrap text-[11px] text-muted-foreground">
                            po korekcie {money(r.gross_after_corrections, r.currency || 'UAH')}
                          </div>
                        )}
                        {r.status === 'issued' &&
                          !r.corrected_to_zero &&
                          r.payment_status &&
                          r.payment_status !== 'paid' && <DueInfo row={r} />}
                      </TableCell>
                      <TableCell>
                        <Badge variant={r.status === 'issued' ? 'default' : 'outline'}>
                          {INVOICE_STATUS[r.status]}
                        </Badge>
                      </TableCell>
                      <TableCell onClick={stop} className="whitespace-nowrap text-right">
                        <SalesInvoiceRowMenu
                          row={r}
                          href={href}
                          onTogglePaid={() => togglePaid(r)}
                          onSendKsef={sendable(r) ? () => sendInvoices([r.id]) : undefined}
                          onRemove={deletable(r) ? () => remove(r) : undefined}
                          onChanged={() => load()}
                        />
                      </TableCell>
                    </TableRow>
                  )
                })}
              </TableBody>
            </Table>
          </StickyXScroll>
        </div>
      )}
      {hasMore && !error && (
        <LoadOlder
          shown={rows.length}
          total={null}
          busy={loading}
          onMore={() => setMore({ view, limit: limit + 1000 })}
        />
      )}
      <OffsetDialog
        target={
          offsetFor
            ? {
                number: offsetFor.number,
                currency: offsetFor.currency,
                remaining: Math.max(0, leftToPay(offsetFor)),
              }
            : null
        }
        onOpenChange={o => !o && setOffsetFor(null)}
        onConfirm={input => (offsetFor ? saveOffset(offsetFor, input) : Promise.resolve())}
      />
    </div>
  )
}

/** Termin płatności: ile dni zostało albo minęło, i kwota do zapłaty przy wpłatach częściowych. */
function DueInfo({ row }: { row: SalesInvoiceListRow }) {
  const left = leftToPay(row)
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
        <span
          className={
            days < 0
              ? 'font-medium text-destructive'
              : days <= 3
                ? 'text-amber-700 dark:text-amber-400'
                : 'text-muted-foreground'
          }
        >
          {days < 0 ? `${-days} dni po terminie` : days === 0 ? 'termin dziś' : `za ${days} dni`}
        </span>
      )}
      {row.payment_status === 'partial' && (
        <span className="ml-1 font-medium text-red-600 dark:text-red-400">
          · zostało {left.toLocaleString(APP_LOCALE, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
        </span>
      )}
    </div>
  )
}

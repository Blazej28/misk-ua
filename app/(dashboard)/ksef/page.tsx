'use client'

import { APP_LOCALE } from '@/lib/country'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import { usePathname, useSearchParams } from 'next/navigation'
import { currentSearchParams } from '@/lib/list-scroll'
import { toast } from 'sonner'
import { handleKsefUnavailable } from '@/lib/ksef/unavailable-client'
import {
  AlertTriangle,
  CheckCircle2,
  CircleHelp,
  Download,
  Eye,
  FileCode2,
  Fuel,
  MoreHorizontal,
  RefreshCw,
  Search,
  XCircle,
  EyeOff,
  FileX2,
  Banknote,
  BookCheck,
  Settings2,
  Inbox,
  CalendarClock,
  History,
} from 'lucide-react'
import { useApp } from '@/lib/context'
import { useKsefConnectPrompt } from '@/components/ksef/ksef-connect-prompt'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import { Checkbox } from '@/components/ui/checkbox'
import { Card, CardContent } from '@/components/ui/card'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { BookDialog } from '@/components/ksef-inbox/book-dialog'
import { InvoiceImportModal } from '@/components/ksef/invoice-import-modal'
import { importSelectedKsefInvoices } from '@/lib/ksef/import-selected-client'
import { FuelMonthDialog } from '@/components/ksef-inbox/fuel-month-dialog'
import { MoveMonthDialog } from '@/components/ksef-inbox/move-month-dialog'
import { NotMineDialog } from '@/components/ksef-inbox/not-mine-dialog'
import { canReportNotMine, notMineReasonLabel } from '@/lib/ksef/not-mine-core'
import { AskClientDialog } from '@/components/ksef-inbox/ask-client-dialog'
import { PartialPaymentDialog } from '@/components/ksef-inbox/partial-payment-dialog'
import { HistoryExportButton } from '@/components/audit/history-export-dialog'
import { PURCHASE_MONTH_RULES, type PurchaseMonthRule } from '@/lib/ksef/booking-month'
import {
  BOOKING_LABELS,
  INVOICING_MODE_LABELS,
  KPIR_CATEGORIES,
  PAYMENT_STATUS_LABELS,
  REVIEW_STATUS_LABELS,
  type InboxInvoice,
  type InvoicingMode,
  type PaymentStatus,
  type ReviewStatus,
} from '@/lib/ksef/inbox-types'

type Direction = 'purchase' | 'sale'

interface InboxResponse {
  invoices: InboxInvoice[]
  company: {
    id: string
    name: string
    nip: string
    invoicing_mode: InvoicingMode
    purchase_month_rule?: PurchaseMonthRule | null
  } | null
  integration: {
    connection_status: string
    auto_sync_enabled: boolean
    auto_sync_days_back: number
    last_auto_sync_at: string | null
    last_auto_sync_status: string | null
    last_auto_sync_message: string | null
  } | null
  runs: { started_at: string; status: string; trigger: string; created_count: number; message: string | null }[]
  oldest_issue_date?: string | null
  /** „Nie znam tej faktury → zapytaj klienta” dostępne (księgowa firmy, faktury zakupu, funkcja włączona) */
  ask_client?: boolean
}

const money = (v: number, cur = 'PLN') =>
  new Intl.NumberFormat(APP_LOCALE, { style: 'currency', currency: cur || 'PLN' }).format(Number(v) || 0)

const dt = (v?: string | null) =>
  v ? new Date(v).toLocaleString(APP_LOCALE, { dateStyle: 'short', timeStyle: 'short' }) : '—'

const REVIEW_STYLE: Record<ReviewStatus, string> = {
  new: 'bg-blue-500/10 text-blue-700 dark:text-blue-300 border-blue-500/20',
  accepted: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/20',
  to_clarify: 'bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/20',
  rejected: 'bg-red-500/10 text-red-700 dark:text-red-300 border-red-500/20',
  hidden: 'bg-muted text-muted-foreground',
}

const PAYMENT_STYLE: Record<PaymentStatus, string> = {
  unpaid: 'text-muted-foreground',
  partial: 'text-amber-700 dark:text-amber-300',
  paid: 'text-emerald-700 dark:text-emerald-300',
  transfer_ordered: 'text-blue-700 dark:text-blue-300',
}

export default function KsefInboxPage() {
  const { activeCompany } = useApp()
  const companyId = activeCompany?.id

  // „/ksef?status=not_mine” – z „Mojego dnia” i „KSeF klientów” prosto do zgłoszeń
  const routerParams = useSearchParams()
  const pathname = usePathname()
  // Filtry są w adresie, żeby „Wstecz” z faktury wracał do tej samej listy i w to samo miejsce
  const initial = useRef(currentSearchParams(routerParams, pathname)).current
  const [direction, setDirection] = useState<Direction>(initial.get('kier') === 'sale' ? 'sale' : 'purchase')
  const [review, setReview] = useState(initial.get('status') || 'all')
  const [payment, setPayment] = useState(initial.get('plat') || 'all')
  const [booking, setBooking] = useState(initial.get('ksieg') || 'all')
  const [query, setQuery] = useState(initial.get('q') ?? '')
  const [debounced, setDebounced] = useState(query)
  const [data, setData] = useState<InboxResponse | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [syncing, setSyncing] = useState(false)
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [partialFor, setPartialFor] = useState<InboxInvoice | null>(null)
  const [bookFor, setBookFor] = useState<{ invoices: InboxInvoice[]; skipped: number } | null>(null)
  const [moveFor, setMoveFor] = useState<InboxInvoice[] | null>(null)
  const [askFor, setAskFor] = useState<InboxInvoice | null>(null)
  const [notMineFor, setNotMineFor] = useState<InboxInvoice | null>(null)
  const [olderOpen, setOlderOpen] = useState(false)
  const [fuelOpen, setFuelOpen] = useState(false)

  useEffect(() => {
    const t = setTimeout(() => setDebounced(query), 300)
    return () => clearTimeout(t)
  }, [query])

  useEffect(() => {
    const sp = new URLSearchParams(window.location.search)
    const set = (k: string, v: string, none: string) => (v === none ? sp.delete(k) : sp.set(k, v))
    set('kier', direction, 'purchase')
    set('status', review, 'all')
    set('plat', payment, 'all')
    set('ksieg', booking, 'all')
    set('q', debounced, '')
    const s = sp.toString()
    const href = s ? `${pathname}?${s}` : pathname
    if (href !== `${window.location.pathname}${window.location.search}`)
      window.history.replaceState(window.history.state, '', href)
  }, [direction, review, payment, booking, debounced, pathname])

  const load = useCallback(async () => {
    if (!companyId) return
    setLoading(true)
    setError(null)
    const sp = new URLSearchParams({ company_id: companyId, direction, review, payment, booking })
    if (debounced) sp.set('q', debounced)
    try {
      const res = await fetch(`/api/ksef/inbox?${sp}`, { cache: 'no-store' })
      const json = await res.json()
      if (!res.ok) throw new Error([json.error, json.hint].filter(Boolean).join(' — '))
      setData(json)
      setSelected(new Set())
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setLoading(false)
    }
  }, [companyId, direction, review, payment, booking, debounced])

  useEffect(() => {
    load()
  }, [load])

  const mode: InvoicingMode = data?.company?.invoicing_mode ?? 'external'
  const invoices = data?.invoices ?? []

  const stats = useMemo(() => {
    const s = { new: 0, clarify: 0, unbooked: 0, gross: 0 }
    for (const i of invoices) {
      if (i.review_status === 'new') s.new++
      if (i.review_status === 'to_clarify') s.clarify++
      if (i.booking_type === 'none' && i.review_status !== 'rejected') s.unbooked++
      if (i.currency === 'PLN') s.gross += Number(i.gross_amount) || 0
    }
    return s
  }, [invoices])

  const patch = async (ids: string[], body: Record<string, unknown>, okMsg: string) => {
    const results = await Promise.all(
      ids.map(id =>
        fetch(`/api/ksef/inbox/${id}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        }).then(async r =>
          r.ok ? null : (((await r.json().catch(() => ({}))) as { error?: string }).error ?? 'błąd'),
        ),
      ),
    )
    const errors = results.filter((e): e is string => e !== null)
    if (errors.length) {
      const first = errors[0]
      toast.error(ids.length > 1 ? `Nie udało się zapisać ${errors.length} z ${ids.length}: ${first}` : first)
    } else toast.success(ids.length > 1 ? `${okMsg} (${ids.length})` : okMsg)
    load()
    return errors.length === 0
  }

  // „Zaksięguj i następna”: kolejne niezaksięgowane faktury z listy, w kolejności na ekranie
  const unbookedQueue = (afterId: string) => {
    const open = invoices.filter(i => i.booking_type === 'none' && i.review_status !== 'rejected')
    const idx = open.findIndex(i => i.id === afterId)
    return idx < 0 ? open.filter(i => i.id !== afterId) : [...open.slice(idx + 1), ...open.slice(0, idx)]
  }
  const bookCurrent = bookFor?.invoices.length === 1 ? bookFor.invoices[0] : null
  const bookRemaining = bookCurrent ? unbookedQueue(bookCurrent.id).length : 0

  const monthRule: PurchaseMonthRule = data?.company?.purchase_month_rule ?? 'issue'
  const saveMonthRule = async (rule: PurchaseMonthRule) => {
    if (!companyId) return
    const res = await fetch(`/api/companies/${companyId}/invoicing-mode`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ purchase_month_rule: rule }),
    })
    const json = await res.json().catch(() => ({}))
    if (!res.ok) toast.error(json.error || 'Nie udało się zapisać reguły')
    else toast.success('Zapisano regułę miesiąca dla nowych księgowań')
    load()
  }

  const ksefConnect = useKsefConnectPrompt()
  const syncNow = async () => {
    if (!companyId) return
    setSyncing(true)
    try {
      const res = await fetch('/api/ksef/inbox/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ company_id: companyId }),
      })
      const json = await res.json()
      if (json.noConnection) {
        // Firma bez połączenia z KSeF: od razu okno „Połącz z KSeF”, po połączeniu pobieranie rusza samo
        ksefConnect.prompt(() => void syncNow())
        return
      }
      if (json.unavailable) handleKsefUnavailable(companyId, json.message)
      else if (json.status === 'ok') toast.success(`Pobrano z KSeF: ${json.fetched}, nowych: ${json.created}`)
      else if (json.status === 'partial')
        toast.warning(`Pobrano częściowo (nowych: ${json.created}). ${json.message ?? ''}`)
      else toast.error(json.message || json.error || 'Nie udało się pobrać faktur')
      load()
    } finally {
      setSyncing(false)
    }
  }

  const toggle = (id: string) =>
    setSelected(prev => {
      const n = new Set(prev)
      if (n.has(id)) n.delete(id)
      else n.add(id)
      return n
    })
  const allChecked = invoices.length > 0 && selected.size === invoices.length
  const selectedInvoices = invoices.filter(i => selected.has(i.id))
  const selectedUnbooked = selectedInvoices.filter(i => i.booking_type === 'none')
  const selectedBooked = selectedInvoices.filter(i => i.booking_type !== 'none')
  // Najstarsza pobrana faktura (bez filtrów listy) – podpowiedź „Pobierz wcześniejsze”
  const oldest = data?.oldest_issue_date ?? null

  if (!companyId) {
    return (
      <div className="flex min-h-[50vh] flex-col items-center justify-center gap-2 text-center">
        <Inbox className="h-10 w-10 text-muted-foreground" />
        <p className="font-medium">Wybierz firmę w przełączniku u góry</p>
      </div>
    )
  }

  const integ = data?.integration
  const salesBlocked = direction === 'sale' && mode === 'in_app'

  return (
    <div className="space-y-6">
      {ksefConnect.dialog}
      {/* Nagłówek */}
      <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight">Faktury z KSeF</h1>
          <p className="text-sm text-muted-foreground">
            {activeCompany?.name} · NIP {activeCompany?.nip} ·{' '}
            <Link href={`/companies/${companyId}`} className="text-primary hover:underline">
              {INVOICING_MODE_LABELS[mode].title}
            </Link>
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <HistoryExportButton companyId={companyId} />
          <Button
            variant="outline"
            onClick={() => setFuelOpen(true)}
            title="Faktury za paliwo, serwis, opony, parking i leasing aut z miesiąca z odliczeniem VAT 50% albo 100%"
          >
            <Fuel className="mr-2 h-4 w-4" /> Paliwo i koszty aut
          </Button>
          <Button variant="outline" asChild>
            <Link href={`/companies/${companyId}#ksef`}>
              <Settings2 className="mr-2 h-4 w-4" /> Ustawienia pobierania
            </Link>
          </Button>
          <Button
            variant="outline"
            onClick={() => setOlderOpen(true)}
            title="Pobierz faktury z wcześniejszego okresu (wybrany zakres albo od początku KSeF)"
          >
            <History className="mr-2 h-4 w-4" /> Pobierz wcześniejsze
          </Button>
          <Button onClick={syncNow} disabled={syncing}>
            <RefreshCw className={`mr-2 h-4 w-4 ${syncing ? 'animate-spin' : ''}`} />
            {syncing ? 'Pobieram…' : 'Pobierz teraz'}
          </Button>
        </div>
      </div>

      {/* Stan automatycznego pobierania */}
      <div className="flex flex-wrap items-center gap-x-6 gap-y-2 rounded-lg border bg-card px-4 py-3 text-sm">
        {integ ? (
          <>
            <span className="flex items-center gap-2">
              {integ.auto_sync_enabled ? (
                <CheckCircle2 className="h-4 w-4 text-emerald-700 dark:text-emerald-400" />
              ) : (
                <XCircle className="h-4 w-4 text-muted-foreground" />
              )}
              Automatyczne pobieranie {integ.auto_sync_enabled ? 'włączone (codziennie rano)' : 'wyłączone'}
            </span>
            <span className="text-muted-foreground">Ostatnio: {dt(integ.last_auto_sync_at)}</span>
            {oldest && (
              <span className="text-muted-foreground">
                Pobrane od: {oldest.slice(8, 10)}.{oldest.slice(5, 7)}.{oldest.slice(0, 4)} ·{' '}
                <button type="button" className="text-primary hover:underline" onClick={() => setOlderOpen(true)}>
                  pobierz wcześniejsze
                </button>
              </span>
            )}
            {integ.last_auto_sync_status && integ.last_auto_sync_status !== 'ok' && (
              <span className="flex items-center gap-1 text-amber-700 dark:text-amber-300">
                <AlertTriangle className="h-4 w-4" /> {integ.last_auto_sync_message}
              </span>
            )}
            {integ.connection_status !== 'connected' && (
              <Link href="/integrations/ksef" className="text-primary hover:underline">
                Połączenie z KSeF: {integ.connection_status} — sprawdź
              </Link>
            )}
          </>
        ) : (
          <span className="flex items-center gap-2 text-muted-foreground">
            <AlertTriangle className="h-4 w-4" /> Firma nie ma skonfigurowanej integracji KSeF.{' '}
            <Link href="/integrations/ksef" className="text-primary hover:underline">
              Skonfiguruj
            </Link>
          </span>
        )}
        <span className="flex items-center gap-2 lg:ml-auto">
          <CalendarClock className="h-4 w-4 text-muted-foreground" />
          <span className="text-muted-foreground">Miesiąc kosztu:</span>
          <Select value={monthRule} onValueChange={v => saveMonthRule(v as PurchaseMonthRule)}>
            <SelectTrigger className="h-8 w-[220px]" aria-label="Reguła miesiąca księgowego">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {PURCHASE_MONTH_RULES.map(r => (
                <SelectItem key={r.value} value={r.value}>
                  {r.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </span>
      </div>

      {/* Kafelki */}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {[
          { label: 'Nowe do przejrzenia', value: stats.new },
          { label: 'Do wyjaśnienia', value: stats.clarify },
          { label: 'Niezaksięgowane', value: stats.unbooked },
          { label: 'Suma brutto (PLN)', value: money(stats.gross) },
        ].map(k => (
          <Card key={k.label}>
            <CardContent className="p-4">
              <p className="text-xs text-muted-foreground">{k.label}</p>
              <p className="mt-1 text-xl font-semibold tabular-nums">{k.value}</p>
            </CardContent>
          </Card>
        ))}
      </div>

      {/* Zakładki i filtry */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <Tabs value={direction} onValueChange={v => setDirection(v as Direction)}>
          <TabsList>
            <TabsTrigger value="purchase">Zakupy (koszty)</TabsTrigger>
            <TabsTrigger value="sale">Sprzedaż</TabsTrigger>
          </TabsList>
        </Tabs>
        <div className="flex flex-wrap gap-2">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={query}
              onChange={e => setQuery(e.target.value)}
              placeholder="Numer, kontrahent, NIP"
              className="w-56 pl-9"
            />
          </div>
          <Select value={review} onValueChange={setReview}>
            <SelectTrigger className="w-40">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Każdy status</SelectItem>
              {Object.entries(REVIEW_STATUS_LABELS).map(([k, v]) => (
                <SelectItem key={k} value={k}>
                  {v}
                </SelectItem>
              ))}
              <SelectItem value="not_mine">Zgłoszone: to nie nasza</SelectItem>
            </SelectContent>
          </Select>
          <Select value={payment} onValueChange={setPayment}>
            <SelectTrigger className="w-40">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Każda płatność</SelectItem>
              {Object.entries(PAYMENT_STATUS_LABELS).map(([k, v]) => (
                <SelectItem key={k} value={k}>
                  {v}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select value={booking} onValueChange={setBooking}>
            <SelectTrigger className="w-44">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Księgowanie: wszystkie</SelectItem>
              {Object.entries(BOOKING_LABELS).map(([k, v]) => (
                <SelectItem key={k} value={k}>
                  {v}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      {salesBlocked && (
        <div className="rounded-lg border border-dashed px-4 py-3 text-sm text-muted-foreground">
          Ten klient wystawia faktury w SuperKsięgowej, więc jego sprzedaży nie pobieramy z KSeF automatycznie. Lista
          poniżej pokazuje tylko faktury pobrane wcześniej.
        </div>
      )}

      {/* Akcje masowe */}
      {selected.size > 0 && (
        <div className="flex flex-wrap items-center gap-2 rounded-lg border bg-muted/50 px-3 py-2 text-sm">
          <span className="mr-2 font-medium">Zaznaczone: {selected.size}</span>
          {selectedUnbooked.length > 0 && (
            <Button
              size="sm"
              onClick={() => setBookFor({ invoices: selectedUnbooked, skipped: selectedBooked.length })}
            >
              <BookCheck className="mr-1 h-4 w-4" /> Zaksięguj zaznaczone ({selectedUnbooked.length})
            </Button>
          )}
          {selectedBooked.length > 0 && (
            <Button size="sm" variant="outline" onClick={() => setMoveFor(selectedBooked)}>
              <CalendarClock className="mr-1 h-4 w-4" /> Przenieś do miesiąca ({selectedBooked.length})
            </Button>
          )}
          <Button
            size="sm"
            variant="outline"
            onClick={() => patch([...selected], { review_status: 'accepted' }, 'Zaakceptowano')}
          >
            <CheckCircle2 className="mr-1 h-4 w-4" /> Akceptuj
          </Button>
          <Button
            size="sm"
            variant="outline"
            onClick={() => patch([...selected], { review_status: 'to_clarify' }, 'Oznaczono do wyjaśnienia')}
          >
            <CircleHelp className="mr-1 h-4 w-4" /> Do wyjaśnienia
          </Button>
          <Button
            size="sm"
            variant="outline"
            onClick={() => patch([...selected], { payment_status: 'paid' }, 'Oznaczono jako zapłacone')}
          >
            <Banknote className="mr-1 h-4 w-4" /> Zapłacone
          </Button>
        </div>
      )}

      {/* Tabela */}
      <div className="rounded-lg border bg-card">
        {error ? (
          <div className="flex items-start gap-2 p-6 text-sm text-destructive">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" /> {error}
          </div>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-10">
                  <Checkbox
                    checked={allChecked}
                    onCheckedChange={v => setSelected(v ? new Set(invoices.map(i => i.id)) : new Set())}
                    aria-label="Zaznacz wszystkie"
                  />
                </TableHead>
                <TableHead>Data</TableHead>
                <TableHead>Numer</TableHead>
                <TableHead>{direction === 'purchase' ? 'Sprzedawca' : 'Nabywca'}</TableHead>
                <TableHead className="text-right">Brutto</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Płatność</TableHead>
                <TableHead>Księgowanie</TableHead>
                <TableHead className="w-10" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {loading && invoices.length === 0 && (
                <TableRow>
                  <TableCell colSpan={9} className="py-10 text-center text-muted-foreground">
                    Ładowanie…
                  </TableCell>
                </TableRow>
              )}
              {!loading && invoices.length === 0 && (
                <TableRow>
                  <TableCell colSpan={9} className="py-12 text-center">
                    <p className="font-medium">Brak faktur</p>
                    <p className="text-sm text-muted-foreground">
                      Kliknij „Pobierz teraz” albo poczekaj na poranne pobieranie.
                    </p>
                  </TableCell>
                </TableRow>
              )}
              {invoices.map(inv => {
                const partyName = direction === 'purchase' ? inv.seller_name : inv.buyer_name
                const partyNip =
                  direction === 'purchase' ? inv.seller_nip : (inv.buyer_nip ?? inv.buyer_identifier_value)
                const cat = KPIR_CATEGORIES.find(c => c.key === inv.kpir_category)
                return (
                  <TableRow key={inv.id} data-state={selected.has(inv.id) ? 'selected' : undefined}>
                    <TableCell>
                      <Checkbox
                        checked={selected.has(inv.id)}
                        onCheckedChange={() => toggle(inv.id)}
                        aria-label="Zaznacz"
                      />
                    </TableCell>
                    <TableCell className="whitespace-nowrap tabular-nums">{inv.issue_date ?? '—'}</TableCell>
                    <TableCell>
                      <Link href={`/ksef/${inv.id}`} className="font-medium hover:underline">
                        {inv.invoice_number}
                      </Link>
                      <p className="max-w-[220px] truncate text-xs text-muted-foreground" title={inv.ksef_number}>
                        {inv.ksef_number}
                      </p>
                    </TableCell>
                    <TableCell>
                      <p className="max-w-[240px] truncate">{partyName ?? '—'}</p>
                      <p className="text-xs text-muted-foreground">{partyNip ?? ''}</p>
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-right font-medium tabular-nums">
                      {money(inv.gross_amount, inv.currency)}
                    </TableCell>
                    <TableCell>
                      <Badge variant="outline" className={REVIEW_STYLE[inv.review_status]}>
                        {REVIEW_STATUS_LABELS[inv.review_status]}
                      </Badge>
                      {inv.not_mine_at && (
                        <Link
                          href={`/ksef/${inv.id}`}
                          className="mt-1 block max-w-[220px] text-[11px] text-rose-700 hover:underline dark:text-rose-300"
                          title={inv.not_mine_note ?? ''}
                        >
                          „To nie moja faktura”: {notMineReasonLabel(inv.not_mine_reason)}
                          {inv.not_mine_confirmed_at ? ' – potwierdzone' : ' – do potwierdzenia'}
                        </Link>
                      )}
                      {inv.own_check === 'ask' && !inv.not_mine_at && (
                        <Link
                          href={`/ksef/${inv.id}`}
                          className="mt-1 block max-w-[220px] text-[11px] text-rose-700 hover:underline dark:text-rose-300"
                          title="Faktura jest zapłacona, ale tej płatności nie ma na koncie firmy"
                        >
                          Czy to zakup firmy? Brak płatności na koncie firmy
                        </Link>
                      )}
                      {inv.client_question_at && !inv.client_answer_at && (
                        <p
                          className="mt-1 text-[11px] text-rose-700 dark:text-rose-300"
                          title={inv.client_question ?? ''}
                        >
                          Zapytano klienta – czeka na odpowiedź
                        </p>
                      )}
                      {inv.client_answer_at && (
                        <p
                          className="mt-1 max-w-[220px] text-[11px] text-emerald-700 dark:text-emerald-300"
                          title={inv.client_answer ?? ''}
                        >
                          Klient: {inv.client_answer_known ? 'to nasz zakup' : 'dokument odrzucony, to nie nasz zakup'}
                          {inv.client_answer ? ` – ${inv.client_answer}` : ''}
                        </p>
                      )}
                    </TableCell>
                    <TableCell className={`text-sm ${PAYMENT_STYLE[inv.payment_status]}`}>
                      {PAYMENT_STATUS_LABELS[inv.payment_status]}
                      {inv.payment_status === 'partial' && inv.paid_amount != null && (
                        <div className="whitespace-nowrap text-[11px] text-muted-foreground">
                          {money(Number(inv.paid_amount), inv.currency)} z {money(inv.gross_amount, inv.currency)}
                        </div>
                      )}
                    </TableCell>
                    <TableCell className="text-sm">
                      {inv.booking_type === 'none' ? (
                        <span className="text-muted-foreground">—</span>
                      ) : (
                        <span title={inv.gl_account ? `Konto ${inv.gl_account}` : cat?.label}>
                          {BOOKING_LABELS[inv.booking_type]}
                          {inv.gl_account ? (
                            <span className="text-muted-foreground"> · konto {inv.gl_account}</span>
                          ) : (
                            cat && <span className="text-muted-foreground"> · kol. {cat.column}</span>
                          )}
                          {inv.booking_date &&
                            inv.issue_date &&
                            inv.booking_date.slice(0, 7) !== inv.issue_date.slice(0, 7) && (
                              <span
                                className="block text-xs text-amber-700 dark:text-amber-300"
                                title={`Data księgowania ${inv.booking_date}`}
                              >
                                w miesiącu {inv.booking_date.slice(5, 7)}.{inv.booking_date.slice(0, 4)}
                              </span>
                            )}
                        </span>
                      )}
                    </TableCell>
                    <TableCell>
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button variant="ghost" size="icon" aria-label="Akcje">
                            <MoreHorizontal className="h-4 w-4" />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end" className="w-56">
                          <DropdownMenuItem asChild>
                            <Link href={`/ksef/${inv.id}`}>
                              <Eye className="mr-2 h-4 w-4" /> Podgląd i druk PDF
                            </Link>
                          </DropdownMenuItem>
                          <DropdownMenuItem asChild>
                            <a href={`/api/ksef/inbox/${inv.id}/xml?download=1`}>
                              <FileCode2 className="mr-2 h-4 w-4" /> Pobierz XML
                            </a>
                          </DropdownMenuItem>
                          <DropdownMenuSeparator />
                          <DropdownMenuLabel className="text-xs text-muted-foreground">Oznacz</DropdownMenuLabel>
                          <DropdownMenuItem
                            onClick={() => patch([inv.id], { review_status: 'accepted' }, 'Zaakceptowano')}
                          >
                            <CheckCircle2 className="mr-2 h-4 w-4" /> Zaakceptowana
                          </DropdownMenuItem>
                          <DropdownMenuItem
                            onClick={() => patch([inv.id], { review_status: 'to_clarify' }, 'Do wyjaśnienia')}
                          >
                            <CircleHelp className="mr-2 h-4 w-4" /> Do wyjaśnienia
                          </DropdownMenuItem>
                          {data?.ask_client && (
                            <DropdownMenuItem onClick={() => setAskFor(inv)}>
                              <CircleHelp className="mr-2 h-4 w-4 text-rose-600" /> Nie znam tej faktury – zapytaj
                              klienta
                            </DropdownMenuItem>
                          )}
                          {canReportNotMine(inv) && !inv.not_mine_at && (
                            <DropdownMenuItem onClick={() => setNotMineFor(inv)}>
                              <FileX2 className="mr-2 h-4 w-4 text-rose-600" /> To nie moja faktura
                            </DropdownMenuItem>
                          )}
                          <DropdownMenuItem onClick={() => patch([inv.id], { review_status: 'rejected' }, 'Odrzucono')}>
                            <XCircle className="mr-2 h-4 w-4" /> Odrzucona
                          </DropdownMenuItem>
                          <DropdownMenuItem onClick={() => patch([inv.id], { review_status: 'hidden' }, 'Ukryto')}>
                            <EyeOff className="mr-2 h-4 w-4" /> Ukryj
                          </DropdownMenuItem>
                          <DropdownMenuSeparator />
                          <DropdownMenuLabel className="text-xs text-muted-foreground">Płatność</DropdownMenuLabel>
                          {(Object.keys(PAYMENT_STATUS_LABELS) as PaymentStatus[]).map(p => (
                            <DropdownMenuItem
                              key={p}
                              disabled={inv.payment_status === p && p !== 'partial'}
                              onClick={() =>
                                p === 'partial'
                                  ? setPartialFor(inv)
                                  : patch([inv.id], { payment_status: p }, PAYMENT_STATUS_LABELS[p])
                              }
                            >
                              <Banknote className="mr-2 h-4 w-4" />{' '}
                              {p === 'partial' ? 'Zapłacono częściowo…' : PAYMENT_STATUS_LABELS[p]}
                            </DropdownMenuItem>
                          ))}
                          <DropdownMenuSeparator />
                          <DropdownMenuItem onClick={() => setBookFor({ invoices: [inv], skipped: 0 })}>
                            <BookCheck className="mr-2 h-4 w-4" />
                            {inv.booking_type === 'none' ? 'Zaksięguj (koszt / przychód)' : 'Zmień księgowanie'}
                          </DropdownMenuItem>
                          {inv.booking_type !== 'none' && (
                            <DropdownMenuItem
                              onClick={() => patch([inv.id], { booking: { type: 'none' } }, 'Cofnięto księgowanie')}
                            >
                              <Download className="mr-2 h-4 w-4 rotate-180" /> Cofnij księgowanie
                            </DropdownMenuItem>
                          )}
                          {inv.booking_type !== 'none' && (
                            <DropdownMenuItem onClick={() => setMoveFor([inv])}>
                              <CalendarClock className="mr-2 h-4 w-4" /> Przenieś do innego miesiąca
                            </DropdownMenuItem>
                          )}
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </TableCell>
                  </TableRow>
                )
              })}
            </TableBody>
          </Table>
        )}
      </div>

      {data?.runs && data.runs.length > 0 && (
        <details className="rounded-lg border bg-card px-4 py-3 text-sm">
          <summary className="cursor-pointer font-medium">Historia pobierania</summary>
          <ul className="mt-3 space-y-1 text-muted-foreground">
            {data.runs.map(r => (
              <li key={r.started_at}>
                {dt(r.started_at)} · {r.trigger === 'cron' ? 'automatycznie' : 'ręcznie'} · {r.status} · nowych{' '}
                {r.created_count}
                {r.message && r.status !== 'ok' ? ` · ${r.message}` : ''}
              </li>
            ))}
          </ul>
        </details>
      )}

      <PartialPaymentDialog
        invoice={partialFor}
        onOpenChange={v => !v && setPartialFor(null)}
        onConfirm={async (target, r) => {
          await patch(
            [target.id],
            r.payment_status === 'partial' ? r : { payment_status: r.payment_status },
            r.payment_status === 'partial' ? 'Zapisano częściową zapłatę' : PAYMENT_STATUS_LABELS[r.payment_status],
          )
        }}
      />
      <AskClientDialog invoice={askFor} onOpenChange={v => !v && setAskFor(null)} onSent={load} />
      <MoveMonthDialog
        invoices={moveFor}
        onOpenChange={v => !v && setMoveFor(null)}
        onConfirm={async month => {
          // Faktury, które już są w tym miesiącu, zostają bez zmian
          const ids = (moveFor ?? [])
            .filter(i => (i.booking_date ?? i.issue_date ?? '').slice(0, 7) !== month)
            .map(i => i.id)
          if (ids.length) await patch(ids, { move_to_month: month }, 'Przeniesiono do innego miesiąca')
        }}
      />

      <BookDialog
        open={!!bookFor}
        onOpenChange={v => !v && setBookFor(null)}
        invoices={bookFor?.invoices ?? []}
        skipped={bookFor?.skipped ?? 0}
        rule={monthRule}
        defaultType={direction === 'sale' ? 'revenue' : 'cost'}
        companyId={companyId}
        onConfirm={async b => {
          if (bookFor)
            await patch(
              bookFor.invoices.map(i => i.id),
              { booking: b },
              'Zaksięgowano',
            )
        }}
        remaining={bookRemaining}
        onConfirmNext={async b => {
          if (!bookCurrent) return
          const next = unbookedQueue(bookCurrent.id)[0]
          const ok = await patch([bookCurrent.id], { booking: b }, 'Zaksięgowano')
          if (!ok) return
          setBookFor(next ? { invoices: [next], skipped: 0 } : null)
        }}
      />

      <NotMineDialog invoice={notMineFor} onOpenChange={o => !o && setNotMineFor(null)} onDone={load} />

      <FuelMonthDialog open={fuelOpen} onOpenChange={setFuelOpen} companyId={companyId} onBooked={load} />

      <InvoiceImportModal
        open={olderOpen}
        onOpenChange={setOlderOpen}
        onImport={invs => importSelectedKsefInvoices(companyId, invs)}
        onSynced={load}
        companyId={companyId}
        companyName={activeCompany?.name}
      />
    </div>
  )
}

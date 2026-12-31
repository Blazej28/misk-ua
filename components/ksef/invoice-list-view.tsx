'use client'

import { NotMineDialog } from '@/components/ksef-inbox/not-mine-dialog'
import { APP_LOCALE } from '@/lib/country'
import { useState, useEffect, useRef, type ReactNode } from 'react'
import { useRouter, usePathname, useSearchParams } from 'next/navigation'
import { useApp } from '@/lib/context'
import { useCommentCounts } from '@/components/comments/comment-count'
import { useModuleEnabled } from '@/lib/use-company-access'
import { usePageSearch } from '@/lib/page-search'
import {
  buildListSearch,
  currentSearchParams,
  rememberListScroll,
  SCROLL_KEY_PURCHASES,
  useRestoreListScroll,
} from '@/lib/list-scroll'
import { flashRows, newIds, PURCHASES_CHANGED, useLiveList } from '@/lib/live-list'
import { FilterToggle, MonthPicker, UnpaidToggle, currentMonth, monthRange } from '@/components/invoicing/month-picker'
import { Button } from '@/components/ui/button'
import {
  Plus,
  Download,
  Loader2,
  RefreshCw,
  FileText,
  ShoppingCart,
  Columns3,
  Search,
  Trash2,
  HandCoins,
  Send,
  CheckCircle2,
  X,
  UserRound,
} from 'lucide-react'
import Link from 'next/link'
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { type CategoryRow } from '@/components/invoicing/category-ui'
import { dictOptions } from '@/components/invoicing/dict-select'
import { SearchableSelect } from '@/components/ui/searchable-select'
import { toast } from 'sonner'
import { handleKsefUnavailable } from '@/lib/ksef/unavailable-client'
import { PAID_TEXTS } from '@/lib/invoicing/paid-status-texts'
import { toastWithUndo } from '@/lib/undo-toast'
import { PRIVATE_TEXTS } from '@/lib/invoicing/private-purchase-texts'
import { PrivateOwedSummary } from '@/components/invoicing/private-purchase-note'
import { useKsefConnectPrompt } from '@/components/ksef/ksef-connect-prompt'
import { KsefImportedInvoice } from '@/lib/types'
import { InvoiceSummaryCards } from './invoice-summary-cards'
import { InvoiceFilters } from './invoice-filters'
import { MarketplaceGroups } from './marketplace-groups'
import { UnpaidResetDialog } from './unpaid-reset-dialog'
import {
  DEFAULT_HIDDEN_COLUMNS,
  INVOICE_COLUMN_LABELS,
  InvoiceTable,
  PURCHASE_ONLY_COLUMNS,
  type InvoiceColumnKey,
} from './invoice-table'
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { ListHeader, ListHero } from '@/components/invoicing/list-layout'
import { Input } from '@/components/ui/input'

const plnFmt = (n: number) =>
  `${Number(n ?? 0).toLocaleString(APP_LOCALE, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} zł`
import { createCompanyProject, savePurchaseProject } from '@/components/invoicing/purchase-project-picker'
import { api } from '@/lib/http/client'
import type { ProjectChoice } from '@/components/invoicing/project-select'
import { InvoiceDetailPanel } from './invoice-detail-panel'
import { PartialPaymentDialog, type PartialPaymentTarget } from '@/components/ksef-inbox/partial-payment-dialog'
import { OffsetDialog } from '@/components/invoicing/offset-dialog'
import { purchaseRemaining, type OffsetInput } from '@/lib/invoicing/offset'
import type { PartialResult } from '@/lib/ksef/partial-payment'
import {
  Pagination,
  PaginationContent,
  PaginationItem,
  PaginationLink,
  PaginationNext,
  PaginationPrevious,
} from '@/components/ui/pagination'
import { InfoTip } from '@/components/personal/info-tip'
import { useRefundPeople } from '@/components/invoicing/refund-person-select'
import { RefundSummaryDialog } from '@/components/invoicing/refund-summary-dialog'
import { readWorkMonth, saveWorkMonth } from '@/lib/work-month'
import { todayInCountry } from '@/lib/today'

interface PaginationData {
  page: number
  pageSize: number
  totalCount: number
  pageCount: number
}

interface SummaryData {
  totalCount: number
  totalNet: number
  totalVat: number
  totalGross: number
  totalSales: number
  totalPurchases: number
  totalUnpaid?: number
  photoCount?: number
}

export function InvoiceListView({
  fixedSubjectType,
  title = 'Faktury z KSeF',
  subtitle = 'Zarządzaj importowanymi fakturami',
}: {
  /** Stały typ listy: Subject1 sprzedaż, Subject2 zakupy */
  fixedSubjectType?: 'Subject1' | 'Subject2'
  title?: string
  subtitle?: string
} = {}) {
  const { activeCompany } = useApp()
  const router = useRouter()
  const pathname = usePathname()
  const routerParams = useSearchParams()
  // Świeże parametry (po zmianie zakładki router widzi je dopiero w kolejnym renderze)
  const searchParams = currentSearchParams(routerParams, pathname)
  // Stan listy (miesiąc, „niezapłacone”, strona) trzymamy w adresie,
  // żeby „Wstecz” z podglądu faktury wracał dokładnie tu, a nie do początku.
  const initial = useRef({
    month: searchParams.get('m'),
    unpaid: searchParams.get('unpaid') === '1',
    overdue: searchParams.get('po_terminie') === '1',
    page: Number(searchParams.get('p')) || 1,
    // Pozostałe filtry też w adresie: powrót z faktury (i link w nowej karcie) zachowuje filtry
    q: searchParams.get('q') ?? '',
    status: searchParams.get('st') ?? '',
    dateFrom: searchParams.get('od') ?? '',
    dateTo: searchParams.get('do') ?? '',
    origin: searchParams.get('zr') || 'all',
    addedBy: searchParams.get('kto') || 'all',
    rejected: searchParams.get('odrz') === '1',
    refund: searchParams.get('zwrot') === '1',
    refunded: searchParams.get('zwrocone') === '1',
    priv: searchParams.get('pryw') === '1',
    payRequested: searchParams.get('zlec') === '1',
  }).current
  const [invoices, setInvoices] = useState<KsefImportedInvoice[]>([])
  const [selectedInvoices, setSelectedInvoices] = useState<Set<string>>(new Set())
  const [pagination, setPagination] = useState<PaginationData>({
    page: 1,
    pageSize: 25,
    totalCount: 0,
    pageCount: 0,
  })
  const [summary, setSummary] = useState<SummaryData>({
    totalCount: 0,
    totalNet: 0,
    totalVat: 0,
    totalGross: 0,
    totalSales: 0,
    totalPurchases: 0,
  })
  const [loading, setLoading] = useState(true)
  const [selectedInvoice, setSelectedInvoice] = useState<KsefImportedInvoice | null>(null)
  const [partialFor, setPartialFor] = useState<KsefImportedInvoice | null>(null)
  const [offsetFor, setOffsetFor] = useState<KsefImportedInvoice | null>(null)
  const [detailPanelOpen, setDetailPanelOpen] = useState(false)

  // Filters
  // Pole „Szukaj” połączone z lupą w górnym pasku; zapytanie idzie po 300 ms bez pisania
  const searchInput = useRef<HTMLInputElement>(null)
  const [searchText, setSearch, search] = usePageSearch(
    fixedSubjectType === 'Subject2' ? 'Szukaj: dostawca, NIP, numer' : 'Szukaj: kontrahent, NIP, numer',
    () => {
      searchInput.current?.scrollIntoView({ block: 'center', behavior: 'smooth' })
      searchInput.current?.focus({ preventScroll: true })
    },
    initial.q,
  )
  const [subjectType, setSubjectType] = useState<string>(fixedSubjectType ?? '')
  const [status, setStatus] = useState(initial.status)
  const [dateFrom, setDateFrom] = useState(initial.dateFrom)
  const [dateTo, setDateTo] = useState(initial.dateTo)
  // Wybór miesiąca i „niezapłacone” — na listach o stałym typie (Zakupy)
  const [month, setMonth] = useState(initial.month ?? (fixedSubjectType ? currentMonth() : 'all'))
  // Lista o stałym typie (Zakupy) bez miesiąca w adresie: wspólny miesiąc pracy (lib/work-month.ts)
  useEffect(() => {
    if (!fixedSubjectType || initial.month) return
    const saved = readWorkMonth()
    if (saved) setMonth(saved)
  }, [fixedSubjectType, initial.month])
  const [unpaidOnly, setUnpaid] = useState(initial.unpaid)
  const [resetOpen, setResetOpen] = useState(false)
  // „Po terminie”: te same faktury, które liczy „Do zrobienia dziś” na Panelu klienta (także zdjęcia do zatwierdzenia)
  const [overdueOnly, setOverdueOnly] = useState(initial.overdue && fixedSubjectType === 'Subject2')
  const unpaid = unpaidOnly || overdueOnly
  // „Do zwrotu”: zapłacone kartą, a na wyciągu firmy nie ma tej kwoty (wszystkie miesiące)
  const [refundOnly, setRefundOnly] = useState(initial.refund)
  const [refundSummaryOpen, setRefundSummaryOpen] = useState(false)
  // „Zwrócone”: zakupy oznaczone „Zwrócono” (wszystkie miesiące) – tu można cofnąć zwrot
  const [refundedOnly, setRefundedOnly] = useState(initial.refunded && !initial.refund)
  // „Prywatne zakupy”: zakupy z pieniędzy firmy do zwrotu przez osobę (wszystkie miesiące)
  const [privateOnly, setPrivateOnly] = useState(initial.priv && !initial.refund && !initial.refunded)
  // Kategorie kosztów: tylko na liście zakupów
  const withCategories = fixedSubjectType === 'Subject2'
  // Moduł „Projekty i zakresy” wyłączony w firmie: bez pól projekt, zakres i podziału pozycji
  const projectsOn = useModuleEnabled(activeCompany?.id, 'projects')
  const { counts: commentCounts } = useCommentCounts(activeCompany?.id, 'ksef')
  const withProjects = withCategories && projectsOn
  const refundPeople = useRefundPeople(activeCompany?.id, withCategories)
  const [categories, setCategories] = useState<CategoryRow[]>([])
  const [scopes, setScopes] = useState<CategoryRow[]>([])
  const [stores, setStores] = useState<CategoryRow[]>([])
  const [category, setCategory] = useState(searchParams.get('kat') || 'all')
  // Źródło (KSeF / zdjęcie / e-mail), „Dodano przez” i kosz „Odrzucone” — lista zakupów
  const [origin, setOrigin] = useState(initial.origin)
  const [addedBy, setAddedBy] = useState(initial.addedBy)
  const [rejectedOnly, setRejectedOnly] = useState(initial.rejected)
  const [notMineFor, setNotMineFor] = useState<KsefImportedInvoice | null>(null)
  const [rejectedCount, setRejectedCount] = useState(0)
  // „Zlecone do zapłaty” (zakupy): zlecone przez administratora / pracownika, jeszcze niezapłacone
  const [payRequestedOnly, setPayRequestedOnly] = useState(initial.payRequested)
  const [payRequestedCount, setPayRequestedCount] = useState(0)
  // Szybki filtr „Dostawca” (lista zakupów): NIP sprzedawcy albo „n:nazwa”, gdy faktura nie ma NIP
  const [seller, setSeller] = useState(searchParams.get('dost') || 'all')
  const [sellers, setSellers] = useState<{ value: string; name: string; nip: string | null; count: number }[]>([])
  const [submitters, setSubmitters] = useState<{ id: string; name: string }[]>([])
  // Wybór kolumn (zapamiętany w przeglądarce)
  const colsKey = `ksef-list-columns:${fixedSubjectType ?? 'all'}`
  // Zapisujemy też listę kolumn, które ktoś już widział w menu: nowo dodane kolumny
  // (np. „Rodzaj kosztu”, „Opis dostawcy”) zaczynają ukryte także przy starym zapisanym wyborze.
  const seenKey = `${colsKey}:known`
  const [hiddenCols, setHiddenCols] = useState<Set<InvoiceColumnKey>>(new Set(DEFAULT_HIDDEN_COLUMNS))
  useEffect(() => {
    try {
      const v = localStorage.getItem(colsKey)
      if (!v) return
      const hidden = new Set(JSON.parse(v) as InvoiceColumnKey[])
      const known = new Set(
        JSON.parse(localStorage.getItem(seenKey) ?? '["netvat","category","source","addedBy"]') as InvoiceColumnKey[],
      )
      for (const k of DEFAULT_HIDDEN_COLUMNS) if (!known.has(k)) hidden.add(k)
      setHiddenCols(hidden)
      localStorage.setItem(colsKey, JSON.stringify([...hidden]))
      localStorage.setItem(seenKey, JSON.stringify(Object.keys(INVOICE_COLUMN_LABELS)))
    } catch {}
  }, [colsKey, seenKey])
  const toggleCol = (k: InvoiceColumnKey, on: boolean) =>
    setHiddenCols(prev => {
      const n = new Set(prev)
      if (on) n.delete(k)
      else n.add(k)
      try {
        localStorage.setItem(colsKey, JSON.stringify([...n]))
        localStorage.setItem(seenKey, JSON.stringify(Object.keys(INVOICE_COLUMN_LABELS)))
      } catch {}
      return n
    })
  // „Niezapłacone” na liście zakupów: grupy według kontrahenta, w grupie od najbliższego terminu
  const groupBySeller = withCategories && unpaid
  const range = monthRange(month)
  const effFrom = range ? range.from : dateFrom
  const effTo = range ? range.to : dateTo

  // Fetch invoices
  // Odpowiedź starszego zapytania (np. sprzed ostatniej litery) nie nadpisuje nowszej
  const fetchSeq = useRef(0)
  const fetchInvoices = async (page: number = 1, silent = false) => {
    // Bez wybranej firmy API odpowiada 400 – czekamy, aż firma się wczyta (inaczej fałszywy „Błąd pobierania faktur”)
    if (!activeCompany?.id) return
    const seq = ++fetchSeq.current
    // Ciche odświeżenie (w tle) nie pokazuje „Ładowanie…” – lista nie mruga
    if (!silent) setLoading(true)
    try {
      const params = new URLSearchParams({
        page: page.toString(),
        pageSize: pagination.pageSize.toString(),
        ...(activeCompany?.id && { companyId: activeCompany.id }),
        ...(search && { search }),
        ...(subjectType && { subjectType }),
        ...(status && { status }),
        ...(effFrom && !refundOnly && !refundedOnly && !privateOnly && !payRequestedOnly && { dateFrom: effFrom }),
        ...(effTo && !refundOnly && !refundedOnly && !privateOnly && !payRequestedOnly && { dateTo: effTo }),
        ...(refundOnly && { refund: '1' }),
        ...(refundedOnly && !refundOnly && { refund: '2' }),
        ...(withCategories && privateOnly && !refundOnly && !refundedOnly && { refund: '3' }),
        ...(unpaid && { payment: overdueOnly ? 'overdue' : 'unpaid' }),
        ...(overdueOnly && { photoReview: 'all' }),
        ...(withCategories && payRequestedOnly && { payRequested: '1' }),
        ...(withCategories && category !== 'all' && { category }),
        ...(groupBySeller && { group: 'seller' }),
        ...(withCategories && origin !== 'all' && { origin }),
        ...(withCategories && addedBy !== 'all' && { addedBy }),
        ...(withCategories && rejectedOnly && { rejected: '1' }),
        ...(withCategories && seller !== 'all' && { seller }),
        ...(withCategories && { sellers: '1' }),
      })

      const response = await fetch(`/api/ksef/invoices?${params}`)
      if (!response.ok) {
        throw new Error('Failed to fetch invoices')
      }

      const data = await response.json()
      if (seq !== fetchSeq.current) return
      // W tle doszły nowe faktury (np. z WhatsAppa): krótko je podświetlamy
      if (silent) {
        const fresh = newIds(
          invoicesRef.current.map(i => i.id),
          ((data.invoices || []) as KsefImportedInvoice[]).map(i => i.id),
        )
        if (fresh.length && invoicesRef.current.length) flashRows(fresh)
      }
      setInvoices(data.invoices || [])
      if (data.sellers) setSellers(data.sellers)
      setRejectedCount(data.rejectedCount ?? 0)
      setPayRequestedCount(data.payRequestedCount ?? 0)
      setSubmitters(data.submitters ?? [])
      setPagination(
        data.pagination || {
          page: 1,
          pageSize: 25,
          totalCount: 0,
          pageCount: 0,
        },
      )
      setSummary(
        data.summary || {
          totalCount: 0,
          totalNet: 0,
          totalVat: 0,
          totalGross: 0,
          totalSales: 0,
          totalPurchases: 0,
        },
      )
    } catch (error) {
      console.error('Fetch invoices error:', error)
      // Przerwane żądanie (zmiana strony, wygaszony ekran telefonu) to nie błąd
      if (!silent && (error as Error)?.name !== 'AbortError' && seq === fetchSeq.current)
        toast.error('Błąd pobierania faktur')
    } finally {
      if (seq === fetchSeq.current) setLoading(false)
    }
  }

  // Initial fetch and refetch on filter changes (pierwszy raz: strona z adresu)
  const firstLoad = useRef(true)
  useEffect(() => {
    if (!activeCompany?.id) return
    fetchInvoices(firstLoad.current ? initial.page : 1)
    firstLoad.current = false
  }, [
    search,
    subjectType,
    status,
    dateFrom,
    dateTo,
    month,
    unpaid,
    overdueOnly,
    refundOnly,
    refundedOnly,
    privateOnly,
    payRequestedOnly,
    category,
    origin,
    addedBy,
    rejectedOnly,
    seller,
    activeCompany?.id,
  ])

  // Lista na bieżąco (lib/live-list.ts): karta nad listą zatwierdziła / przeniosła fakturę do zakupów →
  // przejście na jej miesiąc, odświeżenie i podświetlenie wiersza; w tle ciche odświeżanie co minutę
  // i po powrocie na kartę przeglądarki (dokumenty z WhatsAppa / e-maila).
  const refetchRef = useRef<() => void>(() => {})
  refetchRef.current = () => fetchInvoices(pagination.page)
  const invoicesRef = useRef<KsefImportedInvoice[]>([])
  invoicesRef.current = invoices
  const pendingFlash = useRef<string[]>([])
  useEffect(() => {
    if (!pendingFlash.current.length) return
    const ids = pendingFlash.current
    if (!ids.some(id => invoices.some(i => i.id === id))) return
    pendingFlash.current = []
    flashRows(ids, { scroll: true })
  }, [invoices])
  useLiveList({
    enabled: !!activeCompany?.id,
    event: fixedSubjectType === 'Subject2' ? PURCHASES_CHANGED : undefined,
    refresh: silent => fetchInvoices(pagination.page, silent),
    onChanged: d => {
      pendingFlash.current = d.ids ?? []
      const datesLocked = refundOnly || refundedOnly || privateOnly || payRequestedOnly
      if (d.month && month !== 'all' && month !== d.month && !datesLocked) setMonth(d.month)
      else fetchInvoices(pagination.page)
    },
  })

  useEffect(() => {
    if (!withCategories || !activeCompany?.id) return
    let off = false
    fetch(`/api/invoicing/categories?company_id=${activeCompany.id}`)
      .then(r => (r.ok ? r.json() : { categories: [] }))
      .then(d => {
        if (!off) setCategories(d.categories ?? [])
      })
      .catch(() => {})
    fetch(`/api/invoicing/scopes?company_id=${activeCompany.id}`)
      .then(r => (r.ok ? r.json() : { categories: [] }))
      .then(d => {
        if (!off) setScopes(d.categories ?? [])
      })
      .catch(() => {})
    fetch(`/api/invoicing/stores?company_id=${activeCompany.id}`)
      .then(r => (r.ok ? r.json() : { categories: [] }))
      .then(d => {
        if (!off) setStores(d.categories ?? [])
      })
      .catch(() => {})
    return () => {
      off = true
    }
  }, [withCategories, activeCompany?.id])

  // Projekty: faktura zakupowa może być kosztem projektu albo kosztem ogólnym
  const [projects, setProjects] = useState<ProjectChoice[]>([])
  useEffect(() => {
    if (!withCategories || !activeCompany?.id) return
    let off = false
    fetch(`/api/projects?company_id=${activeCompany.id}`)
      .then(r => (r.ok ? r.json() : { projects: [] }))
      .then(d => {
        if (!off)
          setProjects((d.projects ?? []).map((p: ProjectChoice) => ({ id: p.id, name: p.name, status: p.status })))
      })
      .catch(() => {})
    return () => {
      off = true
    }
  }, [withCategories, activeCompany?.id])

  const changeProject = async (invoice: KsefImportedInvoice, projectId: string | null) => {
    const prev = { project_id: invoice.project_id ?? null, cost_split: !!invoice.cost_split }
    setInvoices(list => list.map(i => (i.id === invoice.id ? { ...i, project_id: projectId, cost_split: false } : i)))
    try {
      await savePurchaseProject(invoice.id, projectId)
      toast.success(projectId ? 'Przypisano koszt do projektu' : 'Ustawiono jako koszt ogólny')
    } catch (e) {
      setInvoices(list => list.map(i => (i.id === invoice.id ? { ...i, ...prev } : i)))
      toast.error((e as Error).message)
    }
  }

  // „KILKA”: pozycje faktury z osobnym projektem i kategorią (startują z dotychczasowymi)
  const splitInvoice = async (invoice: KsefImportedInvoice) => {
    try {
      await api(`/api/ksef/inbox/${invoice.id}/lines`, { method: 'POST' })
      setInvoices(list => list.map(i => (i.id === invoice.id ? { ...i, project_id: null, cost_split: true } : i)))
      toast.success('Przypisz projekt i kategorię każdej pozycji faktury')
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  const createProject = async (name: string) => {
    if (!activeCompany?.id) throw new Error('Wybierz firmę')
    const p = await createCompanyProject(activeCompany.id, name)
    setProjects(list => [p, ...list])
    return p
  }

  const createProjectFor = async (invoice: KsefImportedInvoice, name: string) => {
    if (!activeCompany?.id) return
    try {
      const p = await createCompanyProject(activeCompany.id, name)
      setProjects(list => [p, ...list])
      await savePurchaseProject(invoice.id, p.id)
      setInvoices(list => list.map(i => (i.id === invoice.id ? { ...i, project_id: p.id, cost_split: false } : i)))
      toast.success(`Utworzono projekt „${p.name}” i przypisano koszt`)
    } catch (e) {
      toast.error((e as Error).message)
      throw e
    }
  }

  const changeCategory = async (invoice: KsefImportedInvoice, categoryId: string | null) => {
    const prev = invoice.category_id ?? null
    setInvoices(list =>
      list.map(i => (i.id === invoice.id ? { ...i, category_id: categoryId, category_ai: false } : i)),
    )
    try {
      const res = await fetch(`/api/ksef/inbox/${invoice.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ category_id: categoryId }),
      })
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'Nie zapisano kategorii')
      // Przy filtrze po kategorii faktura może wypaść z listy
      if (category !== 'all') fetchInvoices(pagination.page)
    } catch (e) {
      setInvoices(list =>
        list.map(i => (i.id === invoice.id ? { ...i, category_id: prev, category_ai: invoice.category_ai } : i)),
      )
      toast.error((e as Error).message)
    }
  }

  const changeStore = async (invoice: KsefImportedInvoice, storeId: string | null) => {
    const prev = invoice.store_id ?? null
    setInvoices(list => list.map(i => (i.id === invoice.id ? { ...i, store_id: storeId } : i)))
    try {
      const res = await fetch(`/api/ksef/inbox/${invoice.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ store_id: storeId }),
      })
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'Nie zapisano sklepu')
    } catch (e) {
      setInvoices(list => list.map(i => (i.id === invoice.id ? { ...i, store_id: prev } : i)))
      toast.error((e as Error).message)
    }
  }

  const changeScope = async (invoice: KsefImportedInvoice, scopeId: string | null) => {
    const prev = invoice.scope_id ?? null
    setInvoices(list => list.map(i => (i.id === invoice.id ? { ...i, scope_id: scopeId } : i)))
    try {
      const res = await fetch(`/api/ksef/inbox/${invoice.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ scope_id: scopeId }),
      })
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'Nie zapisano zakresu')
    } catch (e) {
      setInvoices(list => list.map(i => (i.id === invoice.id ? { ...i, scope_id: prev } : i)))
      toast.error((e as Error).message)
    }
  }

  // Odświeżenie po automatycznym pobraniu z KSeF (wejście w aplikację / Panel klienta)
  useEffect(() => {
    const onSynced = () => refetchRef.current()
    window.addEventListener('ksef-synced', onSynced)
    return () => window.removeEventListener('ksef-synced', onSynced)
  })

  // Zapis stanu listy w adresie (bez nowego wpisu w historii)
  const listSearch = !fixedSubjectType
    ? searchParams.toString()
    : buildListSearch(
        searchParams,
        fixedSubjectType === 'Subject2' ? 'purchases' : 'sales',
        [
          ['m', month],
          ['unpaid', unpaidOnly && '1'],
          ['po_terminie', overdueOnly && '1'],
          ['kat', withCategories && category !== 'all' && category],
          ['dost', withCategories && seller !== 'all' && seller],
          ['p', pagination.page > 1 && String(pagination.page)],
          ['q', search],
          ['st', status],
          ['od', dateFrom],
          ['do', dateTo],
          ['zr', withCategories && origin !== 'all' && origin],
          ['kto', withCategories && addedBy !== 'all' && addedBy],
          ['odrz', withCategories && rejectedOnly && '1'],
          ['zwrot', refundOnly && '1'],
          ['zwrocone', refundedOnly && '1'],
          ['pryw', withCategories && privateOnly && '1'],
          ['zlec', withCategories && payRequestedOnly && '1'],
        ],
        pathname,
      )
  const listHref = listSearch ? `${pathname}?${listSearch}` : pathname
  useEffect(() => {
    if (!fixedSubjectType) return
    if (listHref !== `${pathname}${window.location.search}`)
      window.history.replaceState(window.history.state, '', listHref)
  }, [fixedSubjectType, listHref, pathname])

  /** Adres podglądu faktury; „Wstecz” wraca do listy z tymi samymi filtrami. */
  const invoiceHref = (invoice: KsefImportedInvoice) =>
    `/ksef/${invoice.id}?from=invoices&back=${encodeURIComponent(listHref)}`

  // Po powrocie z podglądu: przewiń do wiersza, z którego otwarto fakturę
  const scrollKey =
    fixedSubjectType === 'Subject2' ? SCROLL_KEY_PURCHASES : `ksef-list-scroll:${fixedSubjectType ?? 'all'}`
  useRestoreListScroll(scrollKey, !loading && invoices.length > 0)

  /** Zmiana statusu płatności z listy; po zmianie powiadomienie z „Cofnij” (przywraca stan sprzed zmiany). */
  const setPaid = async (invoice: KsefImportedInvoice, paid: boolean) => {
    const patch = async (body: Record<string, unknown>) => {
      const res = await fetch(`/api/ksef/inbox/${invoice.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })
      const j = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(j.error || 'Błąd zapisu')
      return j as { invoice?: Partial<KsefImportedInvoice>; previous_payment?: Record<string, unknown> }
    }
    try {
      const j = await patch({ payment_status: paid ? 'paid' : 'unpaid' })
      setInvoices(prev =>
        (unpaid || payRequestedOnly) && paid
          ? prev.filter(i => i.id !== invoice.id)
          : prev.map(i =>
              i.id === invoice.id
                ? {
                    ...i,
                    payment_status: paid ? 'paid' : 'unpaid',
                    ...(paid ? {} : { payment_method: 'user', refund_status: null }),
                  }
                : i,
            ),
      )
      const label = invoice.invoice_number || PAID_TEXTS.invoice
      toastWithUndo(paid ? PAID_TEXTS.markedPaid(label) : PAID_TEXTS.markedUnpaid(label), async () => {
        const back = await patch({
          restore_payment: j.previous_payment ?? { payment_status: invoice.payment_status ?? 'unpaid' },
        })
        if ((unpaid || payRequestedOnly) && paid) await fetchInvoices(pagination.page)
        else setInvoices(prev => prev.map(i => (i.id === invoice.id ? { ...i, ...(back.invoice ?? {}) } : i)))
      })
    } catch (e) {
      toast.error((e as Error).message)
    }
  }
  const togglePaid = (invoice: KsefImportedInvoice) => setPaid(invoice, invoice.payment_status !== 'paid')

  /** Zaznaczone pola wyboru → „Oznacz jako zapłacone”: wiele faktur naraz, z „Cofnij” dla wszystkich. */
  const [bulkPaying, setBulkPaying] = useState(false)
  const markSelectedPaid = async () => {
    const targets = invoices.filter(i => selectedInvoices.has(i.id) && i.payment_status !== 'paid')
    if (!targets.length) {
      toast.info('Zaznaczone faktury są już zapłacone')
      return
    }
    setBulkPaying(true)
    const done: { id: string; previous: Record<string, unknown> }[] = []
    let failed = 0
    try {
      for (let i = 0; i < targets.length; i += 8) {
        const part = targets.slice(i, i + 8)
        const res = await Promise.all(
          part.map(async inv => {
            try {
              const r = await fetch(`/api/ksef/inbox/${inv.id}`, {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ payment_status: 'paid' }),
              })
              const j = await r.json().catch(() => ({}))
              if (!r.ok) return null
              return {
                id: inv.id,
                previous: (j.previous_payment ?? { payment_status: inv.payment_status ?? 'unpaid' }) as Record<
                  string,
                  unknown
                >,
              }
            } catch {
              return null
            }
          }),
        )
        for (const x of res) x ? done.push(x) : failed++
      }
    } finally {
      setBulkPaying(false)
    }
    const ok = new Set(done.map(d => d.id))
    setInvoices(prev =>
      unpaid || payRequestedOnly
        ? prev.filter(i => !ok.has(i.id))
        : prev.map(i => (ok.has(i.id) ? { ...i, payment_status: 'paid', paid_amount: i.gross_amount } : i)),
    )
    setSelectedInvoices(new Set())
    if (failed) toast.error(`Nie udało się oznaczyć ${failed} z ${targets.length}`)
    if (!done.length) return
    toastWithUndo(`Oznaczono jako zapłacone: ${done.length}`, async () => {
      await Promise.all(
        done.map(d =>
          fetch(`/api/ksef/inbox/${d.id}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ restore_payment: d.previous }),
          }),
        ),
      )
      await fetchInvoices(pagination.page)
    })
  }

  // „Zleć do zapłaty”: administrator / pracownik zleca, właściciel płaci później (filtr „Zlecone do zapłaty”)
  const requestPay = async (invoice: KsefImportedInvoice, request: boolean) => {
    try {
      const res = await fetch(`/api/ksef/inbox/${invoice.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pay_request: request }),
      })
      const j = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(j.error || 'Błąd zapisu')
      const saved = (j.invoice ?? {}) as Partial<KsefImportedInvoice>
      const patch = request
        ? {
            pay_requested_at: saved.pay_requested_at ?? new Date().toISOString(),
            pay_requested_by_name: saved.pay_requested_by_name ?? null,
          }
        : { pay_requested_at: null, pay_requested_by_name: null, pay_request_note: null }
      setInvoices(prev =>
        payRequestedOnly && !request
          ? prev.filter(i => i.id !== invoice.id)
          : prev.map(i => (i.id === invoice.id ? { ...i, ...patch } : i)),
      )
      setPayRequestedCount(c => Math.max(0, c + (request ? 1 : -1)))
      toast.success(
        request ? 'Zlecono do zapłaty. Faktura czeka w Pieniądze → „Do zapłacenia”.' : 'Cofnięto zlecenie zapłaty',
      )
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  const savePartial = async (target: PartialPaymentTarget, r: PartialResult) => {
    try {
      const res = await fetch(`/api/ksef/inbox/${target.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(r.payment_status === 'partial' ? r : { payment_status: r.payment_status }),
      })
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'Błąd zapisu')
      setInvoices(prev =>
        (unpaid || payRequestedOnly) && r.payment_status === 'paid'
          ? prev.filter(i => i.id !== target.id)
          : prev.map(i =>
              i.id === target.id ? { ...i, payment_status: r.payment_status, paid_amount: r.paid_amount } : i,
            ),
      )
      toast.success(
        r.payment_status === 'partial'
          ? 'Zapisano częściową zapłatę'
          : r.payment_status === 'paid'
            ? 'Oznaczono jako zapłaconą'
            : 'Oznaczono jako niezapłaconą',
      )
    } catch (e) {
      toast.error((e as Error).message)
      throw e
    }
  }

  /** „Rozliczona kompensatą / potrąceniem…”: kwota, data i dokument; potem „Cofnij” przywraca stan sprzed zmiany. */
  const saveOffset = async (invoice: KsefImportedInvoice, input: OffsetInput) => {
    const patch = async (body: Record<string, unknown>) => {
      const res = await fetch(`/api/ksef/inbox/${invoice.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })
      const j = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(j.error || 'Błąd zapisu')
      return j as { invoice?: Partial<KsefImportedInvoice>; previous_payment?: Record<string, unknown> }
    }
    try {
      const j = await patch({ offset: input })
      const full = j.invoice?.payment_status === 'paid'
      setInvoices(prev =>
        (unpaid || payRequestedOnly) && full
          ? prev.filter(i => i.id !== invoice.id)
          : prev.map(i => (i.id === invoice.id ? { ...i, ...(j.invoice ?? {}) } : i)),
      )
      const label = invoice.invoice_number || PAID_TEXTS.invoice
      toastWithUndo(full ? PAID_TEXTS.markedOffset(label) : PAID_TEXTS.markedOffsetPart(label), async () => {
        const back = await patch({
          restore_payment: j.previous_payment ?? { payment_status: invoice.payment_status ?? 'unpaid' },
        })
        if ((unpaid || payRequestedOnly) && full) await fetchInvoices(pagination.page)
        else setInvoices(prev => prev.map(i => (i.id === invoice.id ? { ...i, ...(back.invoice ?? {}) } : i)))
      })
    } catch (e) {
      toast.error((e as Error).message)
      throw e
    }
  }

  const changeRefund = async (invoice: KsefImportedInvoice, refund: 'to_refund' | 'refunded' | null) => {
    try {
      const res = await fetch(`/api/ksef/inbox/${invoice.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refund_status: refund }),
      })
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'Błąd zapisu')
      const refundedAt = refund === 'refunded' ? todayInCountry() : null
      setInvoices(prev =>
        (refundOnly && refund !== 'to_refund') || (refundedOnly && refund !== 'refunded')
          ? prev.filter(i => i.id !== invoice.id)
          : prev.map(i => (i.id === invoice.id ? { ...i, refund_status: refund, refunded_at: refundedAt } : i)),
      )
      if (refund === 'refunded') {
        // Przypadkowe kliknięcie: „Cofnij” w komunikacie przywraca „do zwrotu”
        toast.success(`Oznaczono „Zwrócono”: ${invoice.invoice_number}`, {
          duration: 10000,
          action: {
            label: 'Cofnij',
            onClick: () =>
              void changeRefund({ ...invoice, refund_status: 'refunded' }, 'to_refund').then(() =>
                fetchInvoices(pagination.page),
              ),
          },
        })
        return
      }
      toast.success(
        refund === null
          ? 'Oznaczono: zapłacono z konta firmy, nie do zwrotu'
          : invoice.refund_status
            ? 'Przywrócono: do zwrotu'
            : 'Oznaczono: do zwrotu pracownikowi – wybierz, komu',
      )
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  // Komu zwrócić (pusto = osoba, która przesłała dokument)
  const changeRefundTo = async (invoice: KsefImportedInvoice, key: string | null) => {
    const before = invoice.refund_to ?? null
    setInvoices(prev => prev.map(i => (i.id === invoice.id ? { ...i, refund_to: key } : i)))
    try {
      const res = await fetch(`/api/ksef/inbox/${invoice.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refund_to: key }),
      })
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'Błąd zapisu')
      const who = key ? refundPeople.find(p => p.key === key)?.name : null
      toast.success(who ? `Do zwrotu: ${who}` : 'Do zwrotu: osoba, która przesłała dokument')
    } catch (e) {
      setInvoices(prev => prev.map(i => (i.id === invoice.id ? { ...i, refund_to: before } : i)))
      toast.error((e as Error).message)
    }
  }

  /** Prywatny zakup z pieniędzy firmy: oznacz (z „Cofnij”), cofnij, rozliczone / znów do zwrotu. */
  const changePrivate = async (invoice: KsefImportedInvoice, action: 'mark' | 'unmark' | 'settled' | 'owed') => {
    const PT = PRIVATE_TEXTS
    const patch = async (body: Record<string, unknown>) => {
      const res = await fetch(`/api/ksef/inbox/${invoice.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })
      const j = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(j.error || PT.saveError)
      return j as { invoice?: Partial<KsefImportedInvoice>; previous_payment?: Record<string, unknown> }
    }
    const apply = (row?: Partial<KsefImportedInvoice>) => {
      if (!row) return
      setInvoices(prev =>
        privateOnly && !row.private_status
          ? prev.filter(i => i.id !== invoice.id)
          : (unpaid || payRequestedOnly || refundOnly) && row.private_status
            ? prev.filter(i => i.id !== invoice.id)
            : prev.map(i => (i.id === invoice.id ? { ...i, ...row } : i)),
      )
    }
    const label = invoice.invoice_number || PAID_TEXTS.invoice
    try {
      if (action === 'mark') {
        const j = await patch({ private: { by: invoice.private_by ?? null } })
        apply(j.invoice)
        toastWithUndo(PT.markedToast(label), async () => {
          const back = await patch({
            private: null,
            ...(j.previous_payment ? { restore_payment: j.previous_payment } : {}),
          })
          if (unpaid || payRequestedOnly || refundOnly) await fetchInvoices(pagination.page)
          else apply(back.invoice)
        })
      } else if (action === 'unmark') {
        const j = await patch({ private: null })
        apply(j.invoice)
        toast.success(PT.unmarkedToast(label))
      } else {
        const j = await patch({ private_settled: action === 'settled' })
        apply(j.invoice)
        if (action === 'settled')
          toastWithUndo(PT.settledToast(label), async () => {
            const back = await patch({ private_settled: false })
            apply(back.invoice)
          })
        else toast.success(PT.owedToast(label))
      }
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  // Czyj to prywatny zakup (lista osób jak „Komu zwrócić?”)
  const changePrivateWho = async (invoice: KsefImportedInvoice, key: string | null) => {
    const before = invoice.private_by ?? null
    setInvoices(prev => prev.map(i => (i.id === invoice.id ? { ...i, private_by: key } : i)))
    try {
      const res = await fetch(`/api/ksef/inbox/${invoice.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ private: { by: key } }),
      })
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || PRIVATE_TEXTS.saveError)
      const who = key ? refundPeople.find(p => p.key === key)?.name : null
      if (who) toast.success(PRIVATE_TEXTS.whoToast(who))
    } catch (e) {
      setInvoices(prev => prev.map(i => (i.id === invoice.id ? { ...i, private_by: before } : i)))
      toast.error((e as Error).message)
    }
  }

  const changeDueDate = async (invoice: KsefImportedInvoice, dueDate: string | null) => {
    const before = invoice.due_date ?? null
    setInvoices(prev => prev.map(i => (i.id === invoice.id ? { ...i, due_date: dueDate } : i)))
    try {
      const res = await fetch(`/api/ksef/inbox/${invoice.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ due_date: dueDate }),
      })
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'Błąd zapisu')
    } catch (e) {
      setInvoices(prev => prev.map(i => (i.id === invoice.id ? { ...i, due_date: before } : i)))
      toast.error((e as Error).message)
    }
  }

  /**
   * „Pobierz z KSeF” — od razu pobiera nowe faktury (od ostatnio pobranej do teraz), bez okna.
   * Import okresu i całej historii jest w Integracje → KSeF.
   */
  const [pulling, setPulling] = useState(false)
  const pullFromKsef = async () => {
    if (!activeCompany?.id) return
    setPulling(true)
    const settings = { label: 'Ustawienia KSeF', onClick: () => router.push('/integrations/ksef') }
    try {
      const res = await fetch('/api/ksef/inbox/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ company_id: activeCompany.id, mode: 'recent' }),
      })
      const json = await res.json().catch(() => ({}))
      if (
        json.noPermission ||
        json.status === 'skipped' ||
        /nie jest skonfigurowany/i.test(String(json.error ?? json.message ?? ''))
      ) {
        toast.error(json.message || json.error || 'Nie można pobrać faktur z KSeF', { action: settings })
      } else if (json.rateLimited) toast.warning(json.message || 'KSeF ogranicza liczbę zapytań. Spróbuj za chwilę.')
      else if (json.status === 'ok')
        toast.success(json.created ? `Pobrano ${json.created} nowych faktur z KSeF` : 'Brak nowych faktur w KSeF')
      else if (json.status === 'partial')
        toast.warning(`Pobrano częściowo (nowych: ${json.created ?? 0}). ${json.message ?? ''}`)
      else toast.error(json.message || json.error || 'Nie udało się pobrać faktur', { action: settings })
      await fetchInvoices(1)
    } catch {
      // Brak odpowiedzi serwera (np. sieć) – traktujemy jak chwilową przerwę i ponawiamy
      handleKsefUnavailable(activeCompany.id, 'Nie udało się połączyć z KSeF')
    } finally {
      setPulling(false)
    }
  }

  const handleInvoiceDelete = async (id: string) => {
    try {
      const response = await fetch(`/api/ksef/invoices/${id}`, {
        method: 'DELETE',
      })

      if (!response.ok) {
        throw new Error('Delete failed')
      }

      await fetchInvoices(pagination.page)
      toast.success('Faktura usunięta')
    } catch (error) {
      console.error('Delete error:', error)
      toast.error('Błąd usuwania faktury')
    }
  }

  const handleInvoiceUpdate = async (id: string, updates: Partial<KsefImportedInvoice>) => {
    try {
      const response = await fetch(`/api/ksef/invoices/${id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(updates),
      })

      if (!response.ok) {
        throw new Error('Update failed')
      }

      // Update local invoice
      const updated = await response.json()
      setSelectedInvoice(updated)
      await fetchInvoices(pagination.page)
    } catch (error) {
      console.error('Update error:', error)
      throw error
    }
  }

  const handleExport = async () => {
    try {
      const filters: any = {}
      if (search) filters.search = search
      if (subjectType) filters.subjectType = subjectType
      if (status) filters.status = status
      if (dateFrom) filters.dateFrom = dateFrom
      if (dateTo) filters.dateTo = dateTo

      const response = await fetch('/api/ksef/invoices/export', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          invoiceIds: selectedInvoices.size > 0 ? Array.from(selectedInvoices) : undefined,
          filters,
        }),
      })

      if (!response.ok) {
        throw new Error('Export failed')
      }

      // Download file
      const blob = await response.blob()
      const url = window.URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `faktury-${todayInCountry()}.csv`
      document.body.appendChild(a)
      a.click()
      window.URL.revokeObjectURL(url)
      document.body.removeChild(a)

      toast.success('Faktury wyeksportowane')
    } catch (error) {
      console.error('Export error:', error)
      toast.error('Błąd eksportu faktur')
    }
  }

  const hasActiveFilters = !!(search || (subjectType && !fixedSubjectType) || status || dateFrom || dateTo)

  const handleReset = () => {
    setSearch('')
    setSubjectType(fixedSubjectType ?? '')
    setStatus('')
    setDateFrom('')
    setDateTo('')
  }

  return (
    <div className="space-y-4">
      <HeroWrap on={!!fixedSubjectType}>
        {fixedSubjectType ? (
          <ListHeader
            title={title}
            subtitle={subtitle}
            icon={fixedSubjectType === 'Subject2' ? ShoppingCart : FileText}
            actions={
              <>
                {fixedSubjectType === 'Subject2' && (
                  <Button variant="outline" size="sm" asChild>
                    <Link href="/invoices/cost">
                      <Plus className="mr-2 h-4 w-4" /> Dodaj fakturę kosztową
                    </Link>
                  </Button>
                )}
                <Button
                  variant="outline"
                  size="sm"
                  onClick={handleExport}
                  disabled={invoices.length === 0 && selectedInvoices.size === 0}
                >
                  <Download className="mr-2 h-4 w-4" /> Eksportuj CSV
                </Button>
                <Button size="sm" onClick={pullFromKsef} disabled={pulling}>
                  {pulling ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <RefreshCw className="mr-2 h-4 w-4" />}{' '}
                  Pobierz z KSeF
                </Button>
              </>
            }
          />
        ) : (
          <div className="flex flex-col items-start gap-4 md:flex-row md:items-center md:justify-between">
            <div>
              <h1 className="text-3xl font-bold">
                {title}{' '}
                <InfoTip icon="help" label="Co tu widać?">
                  {subtitle}
                </InfoTip>
              </h1>
            </div>
            <div className="flex gap-2 w-full md:w-auto">
              <Button onClick={pullFromKsef} disabled={pulling}>
                {pulling ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <RefreshCw className="mr-2 h-4 w-4" />}
                Pobierz z KSeF
              </Button>
              <Button
                variant="outline"
                onClick={handleExport}
                disabled={invoices.length === 0 && selectedInvoices.size === 0}
              >
                <Download className="mr-2 h-4 w-4" />
                Eksportuj CSV
              </Button>
            </div>
          </div>
        )}

        {/* Pasek miesięcy — w tym samym miejscu co w Sprzedaży (zaraz pod tytułem) */}
        {fixedSubjectType && (
          <div className="flex flex-wrap items-center gap-2">
            <MonthPicker
              value={month}
              onChange={m => {
                setMonth(m)
                saveWorkMonth(m)
              }}
            />
            <UnpaidToggle value={unpaidOnly} onChange={setUnpaid} />
            {withCategories && unpaid && (
              <Button
                size="sm"
                variant="outline"
                onClick={() => setResetOpen(true)}
                title="Oznacz naraz wszystkie niezapłacone faktury sprzed wybranego dnia jako zapłacone"
              >
                Zacznij od nowa…
              </Button>
            )}
            {withCategories && (
              <FilterToggle value={overdueOnly} onChange={setOverdueOnly} title="Niezapłacone, z terminem przed dziś">
                Po terminie
              </FilterToggle>
            )}
            {withCategories && (
              <FilterToggle
                value={refundOnly}
                onChange={v => {
                  setRefundOnly(v)
                  if (v) {
                    setRefundedOnly(false)
                    setPrivateOnly(false)
                  }
                }}
                tone="rose"
                title="Zapłacone kartą, a na wyciągu firmy nie ma tej kwoty – prawdopodobnie z prywatnych środków, do zwrotu płacącemu"
              >
                Do zwrotu (karta)
              </FilterToggle>
            )}
            {withCategories && (
              <FilterToggle
                value={refundedOnly}
                onChange={v => {
                  setRefundedOnly(v)
                  if (v) {
                    setRefundOnly(false)
                    setPrivateOnly(false)
                  }
                }}
                tone="rose"
                title="Zakupy oznaczone „Zwrócono” (wszystkie miesiące). Przy każdym „cofnij” przywraca „do zwrotu”."
              >
                Zwrócone
              </FilterToggle>
            )}
            {withCategories && (
              <FilterToggle
                value={privateOnly}
                onChange={v => {
                  setPrivateOnly(v)
                  if (v) {
                    setRefundOnly(false)
                    setRefundedOnly(false)
                  }
                }}
                tone="rose"
                title={PRIVATE_TEXTS.filterTitle}
              >
                <UserRound className="h-3.5 w-3.5" /> {PRIVATE_TEXTS.filter}
              </FilterToggle>
            )}
            {withCategories && privateOnly && !loading && (
              <PrivateOwedSummary invoices={invoices} people={refundPeople} />
            )}
            {withCategories && (
              <FilterToggle
                value={payRequestedOnly}
                onChange={setPayRequestedOnly}
                title="Faktury zlecone do zapłaty („⋯” → „Zleć do zapłaty”), jeszcze niezapłacone – ze wszystkich miesięcy. Zapłać i oznacz jako zapłacone."
              >
                <Send className="h-3.5 w-3.5" /> Zlecone do zapłaty{payRequestedCount ? ` (${payRequestedCount})` : ''}
              </FilterToggle>
            )}
            {withCategories && refundOnly && (
              <Button
                variant="outline"
                size="sm"
                className="h-9 rounded-full"
                onClick={() => setRefundSummaryOpen(true)}
                title="Ile zwrócić każdemu pracownikowi i za co; paczka płatności dla osoby"
              >
                <HandCoins className="mr-1.5 h-4 w-4" />
                Zestawienie zwrotów
              </Button>
            )}
            {withCategories && (
              <>
                <FilterToggle
                  value={rejectedOnly}
                  onChange={setRejectedOnly}
                  tone="rose"
                  title="Kosz: faktury oznaczone jako odrzucone. Nie liczą się w sumach listy."
                >
                  <Trash2 className="h-3.5 w-3.5" /> Odrzucone{rejectedCount ? ` (${rejectedCount})` : ''}
                </FilterToggle>
              </>
            )}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" size="sm" className="h-8 gap-1.5">
                  <Columns3 className="h-4 w-4" /> Kolumny
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuLabel>Pokaż kolumny</DropdownMenuLabel>
                <DropdownMenuSeparator />
                {(Object.keys(INVOICE_COLUMN_LABELS) as InvoiceColumnKey[])
                  .filter(k => withCategories || !PURCHASE_ONLY_COLUMNS.includes(k))
                  .map(k => (
                    <DropdownMenuCheckboxItem
                      key={k}
                      checked={!hiddenCols.has(k)}
                      onCheckedChange={v => toggleCol(k, !!v)}
                      onSelect={e => e.preventDefault()}
                    >
                      {INVOICE_COLUMN_LABELS[k]}
                    </DropdownMenuCheckboxItem>
                  ))}
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        )}

        {/* Summary Cards */}
        {!fixedSubjectType && (
          <InvoiceSummaryCards
            totalCount={summary.totalCount}
            totalSales={summary.totalSales}
            totalPurchases={summary.totalPurchases}
            totalVat={summary.totalVat}
          />
        )}
      </HeroWrap>

      {/* Filters */}
      {fixedSubjectType ? (
        <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap lg:flex-nowrap">
          <div className="relative sm:min-w-[16rem] sm:flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              ref={searchInput}
              type="search"
              className="pl-9"
              placeholder={
                withCategories ? 'Szukaj: dostawca, NIP, numer, nr KSeF' : 'Szukaj: numer, kontrahent, NIP, nr KSeF'
              }
              value={searchText}
              onChange={e => setSearch(e.target.value)}
            />
          </div>
          {/* Filtry listy zakupów w jednej linii z wyszukiwaniem, po prawej stronie */}
          {withCategories && (
            <>
              {/* Szybki filtr: faktury jednego dostawcy w wybranym miesiącu */}
              <SearchableSelect
                options={[
                  { value: 'all', label: 'Wszyscy dostawcy' },
                  ...(seller !== 'all' && !sellers.some(x => x.value === seller)
                    ? [{ value: seller, label: seller.startsWith('n:') ? seller.slice(2) : `NIP ${seller}` }]
                    : []),
                  ...sellers.map(x => ({
                    value: x.value,
                    label: `${x.name} (${x.count})`,
                    keywords: x.nip ?? undefined,
                  })),
                ]}
                value={seller}
                onChange={v => setSeller(v)}
                searchPlaceholder="Szukaj dostawcy lub NIP…"
                className="sm:w-[14rem]"
                aria-label="Filtr dostawcy"
              />
              <SearchableSelect
                options={[
                  { value: 'all', label: 'Wszystkie kategorie' },
                  { value: 'none', label: 'Bez kategorii', muted: true },
                  ...dictOptions(categories, null, true),
                ]}
                value={category}
                onChange={v => setCategory(v)}
                searchPlaceholder="Szukaj kategorii…"
                className="sm:w-[14rem]"
                aria-label="Filtr kategorii"
              />
              {/* Jeden filtr zamiast dwóch: źródło faktury albo status (zaimportowana / przetworzona / wyeksportowana) */}
              <Select
                value={status ? `s:${status}` : origin}
                onValueChange={v => {
                  if (v.startsWith('s:')) {
                    setOrigin('all')
                    setStatus(v.slice(2))
                  } else {
                    setStatus('')
                    setOrigin(v)
                  }
                }}
              >
                <SelectTrigger className="h-9 sm:w-[11.5rem]" aria-label="Źródło i status">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">Wszystkie faktury</SelectItem>
                  <SelectGroup>
                    <SelectLabel>Źródło</SelectLabel>
                    <SelectItem value="ksef">Z KSeF</SelectItem>
                    <SelectItem value="photo">Ze zdjęcia</SelectItem>
                    <SelectItem value="email">Z e-maila</SelectItem>
                    <SelectItem value="misk">Od firm w MiSK</SelectItem>
                  </SelectGroup>
                  <SelectGroup>
                    <SelectLabel>Status</SelectLabel>
                    <SelectItem value="s:imported">Zaimportowane</SelectItem>
                    <SelectItem value="s:processed">Przetworzone</SelectItem>
                    <SelectItem value="s:exported">Wyeksportowane</SelectItem>
                  </SelectGroup>
                </SelectContent>
              </Select>
              <Select value={addedBy} onValueChange={setAddedBy}>
                <SelectTrigger className="h-9 sm:w-[11.5rem]" aria-label="Dodano przez">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">Dodano przez: wszyscy</SelectItem>
                  <SelectItem value="none">Pobrane z KSeF</SelectItem>
                  {submitters.map(p => (
                    <SelectItem key={p.id} value={p.id}>
                      {p.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </>
          )}
          {/* Przy zakupach status jest w filtrze „Wszystkie faktury” w nagłówku */}
          {!withCategories && (
            <Select value={status || 'all'} onValueChange={v => setStatus(v === 'all' ? '' : v)}>
              <SelectTrigger className="sm:w-[180px]">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">wszystkie</SelectItem>
                <SelectItem value="imported">zaimportowane</SelectItem>
                <SelectItem value="processed">przetworzone</SelectItem>
                <SelectItem value="exported">wyeksportowane</SelectItem>
              </SelectContent>
            </Select>
          )}
        </div>
      ) : (
        <InvoiceFilters
          hideDates={!!fixedSubjectType}
          onSearchChange={setSearch}
          onSubjectTypeChange={setSubjectType}
          onStatusChange={setStatus}
          onDateFromChange={setDateFrom}
          onDateToChange={setDateTo}
          onReset={handleReset}
          hasActiveFilters={hasActiveFilters}
          hideSubjectType={!!fixedSubjectType}
        />
      )}

      {withCategories && unpaid && activeCompany?.id && (
        <MarketplaceGroups
          companyId={activeCompany.id}
          money={plnFmt}
          onDone={() => void fetchInvoices(pagination.page)}
        />
      )}
      {resetOpen && activeCompany?.id && (
        <UnpaidResetDialog
          companyId={activeCompany.id}
          money={plnFmt}
          onClose={() => setResetOpen(false)}
          onDone={() => void fetchInvoices(1)}
        />
      )}

      {/* Zaznaczone faktury zakupowe: jedno kliknięcie oznacza wszystkie jako zapłacone */}
      {fixedSubjectType === 'Subject2' && selectedInvoices.size > 0 && (
        <div className="sticky top-0 z-20 flex flex-wrap items-center gap-2 rounded-lg border border-primary/30 bg-background/95 px-3 py-2 shadow-sm backdrop-blur">
          <span className="text-sm font-medium">Zaznaczone: {selectedInvoices.size}</span>
          <Button size="sm" onClick={markSelectedPaid} disabled={bulkPaying}>
            {bulkPaying ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <CheckCircle2 className="mr-2 h-4 w-4" />}
            Oznacz jako zapłacone
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setSelectedInvoices(new Set())} disabled={bulkPaying}>
            <X className="mr-2 h-4 w-4" /> Odznacz
          </Button>
        </div>
      )}

      <NotMineDialog
        invoice={notMineFor}
        onOpenChange={o => !o && setNotMineFor(null)}
        onDone={() => void fetchInvoices(pagination.page)}
      />

      {/* Table */}
      <InvoiceTable
        fixedSubjectType={fixedSubjectType}
        onTogglePaid={fixedSubjectType ? togglePaid : undefined}
        onSetPaid={fixedSubjectType ? setPaid : undefined}
        onPartialPaid={fixedSubjectType ? setPartialFor : undefined}
        onOffset={fixedSubjectType ? setOffsetFor : undefined}
        onPayRequest={withCategories ? requestPay : undefined}
        onRefundChange={withCategories ? changeRefund : undefined}
        refundPeople={withCategories ? refundPeople : undefined}
        onRefundToChange={withCategories ? changeRefundTo : undefined}
        onNotMine={withCategories ? setNotMineFor : undefined}
        onPrivate={withCategories ? changePrivate : undefined}
        onPrivateWho={withCategories ? changePrivateWho : undefined}
        categories={withCategories ? categories : undefined}
        onCategoryChange={withCategories ? changeCategory : undefined}
        scopes={withProjects ? scopes : undefined}
        onScopeChange={withProjects ? changeScope : undefined}
        stores={withCategories ? stores : undefined}
        onStoreChange={withCategories ? changeStore : undefined}
        projects={withProjects ? projects : undefined}
        onProjectChange={withProjects ? changeProject : undefined}
        onProjectCreate={withProjects ? createProjectFor : undefined}
        onSplit={withProjects ? splitInvoice : undefined}
        onCreateProject={withProjects ? createProject : undefined}
        onDueDateChange={withCategories ? changeDueDate : undefined}
        groupBySeller={groupBySeller}
        commentCounts={commentCounts}
        hiddenColumns={fixedSubjectType ? hiddenCols : undefined}
        submitterNames={withCategories ? Object.fromEntries(submitters.map(p => [p.id, p.name])) : undefined}
        invoices={invoices}
        selectedIds={selectedInvoices}
        onSelectionChange={setSelectedInvoices}
        rowHref={invoiceHref}
        onRowClick={invoice => {
          // Pełny podgląd faktury (wizualizacja z XML pobranego z KSeF).
          // Zapamiętujemy przewinięcie (wiersz), żeby „Wstecz” wracał w to samo miejsce.
          rememberListScroll(scrollKey, invoice.id)
          router.push(invoiceHref(invoice))
        }}
        onDelete={handleInvoiceDelete}
        isLoading={loading}
      />

      {/* Pagination */}
      {pagination.pageCount > 1 && (
        <Pagination>
          <PaginationContent>
            <PaginationItem>
              <PaginationPrevious
                href="#"
                onClick={e => {
                  e.preventDefault()
                  if (pagination.page > 1) {
                    fetchInvoices(pagination.page - 1)
                  }
                }}
              />
            </PaginationItem>

            {Array.from({ length: pagination.pageCount }, (_, i) => i + 1)
              .filter(p => {
                const diff = Math.abs(p - pagination.page)
                return diff === 0 || diff === 1 || p === 1 || p === pagination.pageCount
              })
              .map((p, idx, arr) => (
                <div key={p}>
                  {idx > 0 && arr[idx - 1] !== p - 1 && <span className="px-2 text-muted-foreground">...</span>}
                  <PaginationItem>
                    <PaginationLink
                      href="#"
                      isActive={p === pagination.page}
                      onClick={e => {
                        e.preventDefault()
                        fetchInvoices(p)
                      }}
                    >
                      {p}
                    </PaginationLink>
                  </PaginationItem>
                </div>
              ))}

            <PaginationItem>
              <PaginationNext
                href="#"
                onClick={e => {
                  e.preventDefault()
                  if (pagination.page < pagination.pageCount) {
                    fetchInvoices(pagination.page + 1)
                  }
                }}
              />
            </PaginationItem>
          </PaginationContent>
        </Pagination>
      )}

      {/* Modals */}
      {withCategories && activeCompany?.id && (
        <RefundSummaryDialog
          open={refundSummaryOpen}
          onOpenChange={setRefundSummaryOpen}
          companyId={activeCompany.id}
          people={refundPeople}
          onChanged={() => fetchInvoices(pagination.page)}
        />
      )}
      <PartialPaymentDialog
        invoice={partialFor}
        onOpenChange={o => !o && setPartialFor(null)}
        onConfirm={savePartial}
      />
      <OffsetDialog
        target={
          offsetFor
            ? {
                number: offsetFor.invoice_number,
                currency: offsetFor.currency ?? null,
                remaining: purchaseRemaining(offsetFor),
              }
            : null
        }
        onOpenChange={o => !o && setOffsetFor(null)}
        onConfirm={input => (offsetFor ? saveOffset(offsetFor, input) : Promise.resolve())}
      />

      <InvoiceDetailPanel
        invoice={selectedInvoice}
        open={detailPanelOpen}
        onOpenChange={setDetailPanelOpen}
        onUpdate={handleInvoiceUpdate}
      />
    </div>
  )
}

/** Na listach z ustalonym typem (Sprzedaż/Zakupy) nagłówek i statystyki w wyróżnionej sekcji. */
function HeroWrap({ on, children }: { on: boolean; children: ReactNode }) {
  return on ? <ListHero>{children}</ListHero> : <>{children}</>
}

'use client'

import { FILES_ROUTE_PREFIX, originalFileUrl } from '@/lib/storage/file-url'
import { rememberListScroll, useRestoreListScroll, withBack } from '@/lib/list-scroll'
import { CommentCount, useCommentCounts } from '@/components/comments/comment-count'
import { RecordComments } from '@/components/comments/record-comments'
import { ModuleOnly } from '@/components/modules/module-only'
import { REFUND_NOTE, SPOT_METHOD_LABEL, type SpotMethod } from '@/lib/invoicing/paid-on-spot-core'
import { useState, useEffect, useRef } from 'react'
import { useApp } from '@/lib/context'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { StickyXScroll } from '@/components/ui/sticky-x-scroll'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { 
  FileText, 
  Upload, 
  Search, 
  MoreHorizontal, 
  Eye, 
  Download,
  Filter,
  Calendar,
  Building2,
  MessageSquare,
  Loader2,
  Phone,
  Clock,
  ExternalLink,
  ZoomIn,
  ZoomOut,
  RotateCw,
  Landmark,
  FolderKanban,
  Link2,
  StickyNote,
  ShieldCheck,
  BadgeCheck,
  AlertTriangle,
  CheckCircle2,
  Calculator,
  Trash2,
  SlidersHorizontal,
  Mail,
  Ban,
  Forward,
  Receipt,
  Undo2,
  FolderOpen,
  Sparkles,
  Stamp,
  ClipboardCheck,
  UserPlus,
  FileSignature,
} from 'lucide-react'
import { StampPdfDialog, type StampSource } from '@/components/stamps/stamp-pdf-dialog'
import { ST } from '@/lib/stamps/texts'
import { AddToWorkerDialog, type ToWorkerSource } from '@/components/documents/add-to-worker-dialog'
import { TW } from '@/lib/hr/documents/to-worker-texts'
import { Textarea } from '@/components/ui/textarea'
import type { ProjectChoice } from '@/components/invoicing/project-select'
import { ProjectSelect } from '@/components/invoicing/project-select'
import { SearchableSelect } from '@/components/ui/searchable-select'
import { sortByName } from '@/lib/search-text'
import { DocumentLinksDialog, money, type DocRecord, type PaymentInfo } from '@/components/documents/document-links-dialog'
import { useRouter } from 'next/navigation'
import { announceImport, isPdf, PdfPreviewDialog, sendStatement, STATEMENT_EXT, type PdfPreview } from '@/components/bank/statement-import'
import { formatDate } from '@/lib/utils'
import { handOverToImport, IMPORT_PATH, isZipFile } from '@/lib/import/pending-files'
import { toast } from 'sonner'
import { useFileDrop } from '@/lib/files/use-file-drop'
import { withEffectiveMime } from '@/lib/files/mime'
import { EmailInboxCard } from '@/components/invoicing/email-inbox-card'
import { CashierCard } from '@/components/invoicing/cashier-card'
import { CM_T } from '@/lib/documents/company-move-texts'
import { moduleOn, useCompanyAccess } from '@/lib/use-company-access'
import { isCompanyAccountantRole } from '@/lib/auth/accountant-hidden'
import { MoveToProtocolsDialog, canMakeInvoiceFrom, invoiceFromDocument } from '@/components/documents/protocol-actions'
import { DocumentsPageTabs } from '@/components/nav/page-tabs'
import { LT } from '@/lib/licenses/texts'
import { DocumentNextActions } from '@/components/documents/document-next-actions'
import { NA } from '@/lib/documents/next-actions-texts'
import { DocumentFolderDialog, ManageFoldersDialog, useDocumentFolders } from '@/components/documents/document-folders'
import { effectiveFolder, folderLabel, FIXED_FOLDERS, customFolderKey } from '@/lib/contracts/folders'
import { appendUploadFile, tooBigMessage } from '@/lib/storage/staged-upload'
import { ClarifyAnswer, FlowStatusBadge } from '@/components/documents/flow-status'
import { isFlowStatus } from '@/lib/documents/flow'
import { FLOW_STATUS_LABELS } from '@/lib/documents/flow-texts'

interface Document {
  id: string
  company_id: string
  file_name: string
  file_url: string
  file_type: string
  media_content_type?: string
  category: string
  status: string
  extracted_data?: Record<string, unknown>
  sender_phone?: string
  company_name?: string
  message_body?: string
  created_at: string
  updated_at: string
  source: string
  has_media?: boolean
  /** Wgrany wyciąg bankowy (z bank_imports) — otwiera listę operacji zamiast podglądu pliku. */
  bank?: { importId: string; total: number }
  /** Data, której dokument dotyczy (YYYY-MM-DD): wyciąg — koniec okresu, faktura — data wystawienia, inne — data dokumentu. */
  doc_date?: string | null
  /** Okres wyciągu do wyświetlenia w kolumnie „Dotyczy”. */
  period?: { from: string; to: string } | null
  /** Dokument dodany w aplikacji (tabela documents): projekt, kwota, płatność. */
  record?: DocRecord
  /** Teczka przypisana ręcznie (Moje dokumenty → „Teczka”) i umowa, do której dokument jest przypięty. */
  folderKey?: string | null
  contractId?: string | null
  /** Pytanie księgowej („Wymaga wyjaśnienia”) albo odpowiedź klienta. */
  statusNote?: string | null
  /** Wgrany plik z podpisem elektronicznym (Profil Zaufany). */
  eSign?: { count: number; at: string | null; url: string | null } | null
}

interface DocumentRow {
  id: string
  company_id: string
  file_name: string
  file_url: string | null
  mime_type: string | null
  document_type: string | null
  status: string
  description: string | null
  source: string | null
  created_at: string
  updated_at: string
  project_id?: string | null
  amount?: number | string | null
  currency?: string | null
  doc_date?: string | null
  ai_issue_date?: string | null
  counterparty?: string | null
  insurance_policy_id?: string | null
  verification_status?: 'ok' | 'to_verify' | null
  verification_note?: string | null
  tax_authority?: 'zus' | 'us' | null
  payment_method?: string | null
  refund_status?: string | null
  project?: { id: string; name: string } | null
  payment?: PaymentInfo | null
  duplicate_of?: string | null
  ksef_invoice_id?: string | null
  ksef_invoice?: { origin: string | null; description_status: string | null } | null
  sales_invoice_id?: string | null
  superseded_at?: string | null
  folder_key?: string | null
  company_contract_id?: string | null
  /** Status w przepływie klient → księgowa (liczy serwer, z faktury z KSeF, gdy powiązana). */
  flow_status?: string
  status_note?: string | null
  e_signature?: string | null
  e_signed_count?: number | null
  e_signed_at?: string | null
  e_signed_file_url?: string | null
}

/** Faktura ze zdjęcia a Faktury: dubel, wersja z KSeF, szkic / wystawiona w aplikacji. */
function invoiceLinkOf(r: DocumentRow): { label: string; href: string | null; muted: boolean } | null {
  if (r.duplicate_of) return { label: 'Dubel – wysłana drugi raz, nie liczy się podwójnie', href: null, muted: true }
  if (r.ksef_invoice_id && r.ksef_invoice?.origin === 'photo')
    return r.ksef_invoice.description_status === 'to_describe'
      ? { label: 'W Fakturach → Zakupy – czeka na opis fakturzystki', href: `/ksef/${r.ksef_invoice_id}?from=invoices`, muted: false }
      : { label: 'W Fakturach → Zakupy (spoza KSeF) – opisz projekt, pozycje i płatność', href: `/ksef/${r.ksef_invoice_id}?from=invoices`, muted: false }
  if (r.ksef_invoice_id)
    return { label: 'Jest w KSeF – ważniejsza wersja z KSeF, to zdjęcie zostaje w historii', href: r.document_type === 'sales_invoice' ? '/invoices?tab=sales' : '/invoices?tab=purchases', muted: true }
  if (r.sales_invoice_id)
    return r.superseded_at
      ? { label: 'Zapisana w Fakturach sprzedaży', href: `/invoices/sales/${r.sales_invoice_id}`, muted: true }
      : { label: 'Szkic faktury czeka na zatwierdzenie', href: `/invoices/sales/${r.sales_invoice_id}`, muted: false }
  if (r.document_type === 'sales_invoice') return { label: 'Nie ma jej w Fakturach ani w KSeF – przygotuj szkic', href: '/invoices?tab=sales', muted: false }
  if (r.document_type === 'cost_invoice') return { label: 'Czeka na KSeF – kliknij, a w Zakupach „Odczytaj i opisz” doda ją od razu', href: '/invoices?tab=purchases', muted: false }
  return null
}

/** Rodzaje dokumentów do wyboru przy dodawaniu. */
const DOC_KINDS: { value: string; label: string }[] = [
  { value: 'auto', label: 'Rozpoznaj automatycznie (AI)' },
  { value: 'invoice', label: 'Faktura (spoza KSeF)' },
  { value: 'receipt', label: 'Paragon (zakup)' },
  { value: 'cash_report', label: 'Sprzedaż z kasy fiskalnej (raport miesięczny lub dobowe)' },
  { value: 'policy', label: 'Polisa ubezpieczeniowa' },
  { value: 'note', label: 'Notatka' },
  { value: 'contract', label: 'Umowa' },
  { value: 'protocol', label: 'Protokół (odbioru / wykonanych prac)' },
  { value: 'license', label: LT.docKind },
  { value: 'other', label: 'Inny dokument' },
  { value: 'bank_statement', label: 'Wyciąg bankowy' },
]

/** Rodzaje do „Zmień rodzaj” przy zapisanym dokumencie (poprawka rozpoznania AI). */
const RETYPE_KINDS: { value: string; label: string }[] = [
  { value: 'cost_invoice', label: 'Faktura kosztowa (zakup)' },
  { value: 'sales_invoice', label: 'Faktura sprzedaży' },
  { value: 'receipt', label: 'Paragon (zakup)' },
  { value: 'policy', label: 'Polisa ubezpieczeniowa' },
  { value: 'contract', label: 'Umowa' },
  { value: 'protocol', label: 'Protokół (odbioru / wykonanych prac)' },
  { value: 'license', label: LT.docKind },
  { value: 'bank_statement', label: 'Wyciąg bankowy' },
  { value: 'other', label: 'Inny dokument' },
  { value: 'non_accounting', label: 'Nie do księgowania' },
]

/** Komentarze tylko przy dokumentach z tabeli documents (nie przy wyciągach). */
const commentable = (d: { id: string; bank?: unknown }) => !d.bank && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(d.id)

/** Dokument z tabeli documents jako wiersz listy. */
function rowToDocument(r: DocumentRow): Document {
  const type = r.document_type || 'other'
  const amount = r.amount === null || r.amount === undefined || r.amount === '' ? null : Number(r.amount)
  return {
    id: r.id,
    company_id: r.company_id,
    file_name: r.file_name,
    file_url: r.file_url || '',
    file_type: r.mime_type === 'application/pdf' ? 'pdf' : r.mime_type || '',
    media_content_type: r.mime_type || undefined,
    category: type,
    status: r.flow_status ?? r.status,
    statusNote: r.status_note ?? null,
    message_body: r.description || undefined,
    created_at: r.created_at,
    updated_at: r.updated_at,
    source: 'upload',
    doc_date: r.doc_date ?? r.ai_issue_date ?? null,
    folderKey: r.folder_key ?? null,
    contractId: r.company_contract_id ?? null,
    eSign: r.e_signature ? { count: r.e_signed_count ?? 1, at: r.e_signed_at ?? null, url: r.e_signed_file_url ?? null } : null,
    record: {
      id: r.id,
      type,
      name: r.file_name,
      projectId: r.project_id ?? null,
      amount,
      currency: r.currency ?? null,
      docDate: r.doc_date ?? null,
      counterparty: r.counterparty ?? null,
      payment: r.payment ? { ...r.payment, amount: r.payment.amount === undefined ? undefined : Number(r.payment.amount) } : null,
      policyId: r.insurance_policy_id ?? null,
      verification: r.verification_status ?? null,
      verificationNote: r.verification_note ?? null,
      taxAuthority: r.tax_authority ?? null,
      paymentMethod: r.payment_method ?? null,
      refundStatus: r.refund_status ?? null,
      invoiceLink: invoiceLinkOf(r),
      taxInfo: r.verification_note?.startsWith('Informacja podatkowa od księgowej')
        ? r.verification_note.replace('Informacja podatkowa od księgowej: ', 'Odczytano: ')
        : null,
    },
  }
}

/** „Przeanalizuj ponownie (AI)” – teksty wersji kraju. */
const REANALYZE_TEXTS = {
  label: 'Przeanalizuj ponownie (AI)',
  busy: 'AI czyta dokument jeszcze raz…',
  done: 'Dokument przeanalizowany ponownie',
  stillFailed: 'AI dalej nie odczytało tego pliku. Wybierz rodzaj ręcznie: ⋯ → „Zmień rodzaj”.',
  error: 'Nie udało się przeanalizować dokumentu',
}

type SortKey = 'doc_desc' | 'doc_asc' | 'added_desc' | 'added_asc'
const SORTS: { value: SortKey; label: string }[] = [
  { value: 'doc_desc', label: 'Data dokumentu: najnowsze' },
  { value: 'doc_asc', label: 'Data dokumentu: najstarsze' },
  { value: 'added_desc', label: 'Data dodania: najnowsze' },
  { value: 'added_asc', label: 'Data dodania: najstarsze' },
]
/** Data, której dotyczy dokument; bez niej data dodania. */
const docDateOf = (d: { doc_date?: string | null; created_at: string }) => (d.doc_date || d.created_at).slice(0, 10)

const EMPTY_META = {
  name: '',
  description: '',
  amount: '',
  docDate: '',
  counterparty: '',
  projectId: null as string | null,
  addToPolicies: true,
  policyNumber: '',
  insurerName: '',
  policyStart: '',
  policyEnd: '',
}

interface BankImport {
  id: string
  file_name: string | null
  format: string
  date_from: string | null
  date_to: string | null
  total_count: number
  new_count: number
  matched_count: number
  account_number: string | null
  created_at: string
}

const looksLikeStatement = (f: File) => STATEMENT_EXT.test(f.name) || /wyci[aą]g|statement|historia|history_|zestawienie[ _]operacji|mt940|camt/i.test(f.name)

/** Wyciąg jako wiersz listy dokumentów. */
function importToDocument(i: BankImport, companyId: string): Document {
  const period = i.date_from && i.date_to ? `${formatDate(i.date_from)} – ${formatDate(i.date_to)}` : ''
  const acc = i.account_number ? `rachunek …${i.account_number.slice(-4)}` : ''
  const ops = `${i.total_count} operacji${i.new_count !== i.total_count ? ` (nowych ${i.new_count})` : ''}`
  return {
    id: `bank-${i.id}`,
    company_id: companyId,
    file_name: i.file_name || 'Wyciąg bankowy',
    file_url: '',
    file_type: i.format,
    category: 'bank_statement',
    status: 'processed',
    message_body: [i.format === 'history' ? 'Historia rachunku (wstępnie, przed wyciągiem)' : '', period, acc, ops].filter(Boolean).join(' · '),
    created_at: i.created_at,
    updated_at: i.created_at,
    source: 'bank',
    bank: { importId: i.id, total: i.total_count },
    doc_date: i.date_to ?? i.date_from,
    period: i.date_from && i.date_to ? { from: i.date_from, to: i.date_to } : null,
  }
}

const DOCS_SCROLL_KEY = 'documents-list-scroll'

export default function ClientDocumentsPage() {
  const { activeCompany, viewMode } = useApp()
  const router = useRouter()
  // Powiadomienie „Nowy e-mail” w dzwonku: /client/documents?email=<id> otwiera podgląd maila
  const [openEmailId, setOpenEmailId] = useState<string | null>(null)
  useEffect(() => {
    setOpenEmailId(new URLSearchParams(window.location.search).get('email'))
  }, [])
  const [documents, setDocuments] = useState<Document[]>([])
  const [statements, setStatements] = useState<Document[]>([])
  const [previews, setPreviews] = useState<PdfPreview[]>([])
  const [statementAccount, setStatementAccount] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  // Powrót z dokumentu: lista w tym samym miejscu
  useRestoreListScroll(DOCS_SCROLL_KEY, !loading)
  const [searchQuery, setSearchQuery] = useState('')
  const [previewDoc, setPreviewDoc] = useState<Document | null>(null)
  const [imageZoom, setImageZoom] = useState(100)
  const [imageRotation, setImageRotation] = useState(0)
  const [imageError, setImageError] = useState(false)
  const [filterStatus, setFilterStatus] = useState<string>('')
  const [filterCategory, setFilterCategory] = useState<string>('')
  const [filterSource, setFilterSource] = useState<string>('')
  const [filterDateFrom, setFilterDateFrom] = useState<string>('')
  const [filterDateTo, setFilterDateTo] = useState<string>('')
  const [showUploadModal, setShowUploadModal] = useState(false)
  const [uploadedFiles, setUploadedFiles] = useState<File[]>([])
  const [uploading, setUploading] = useState(false)
  const [records, setRecords] = useState<Document[]>([])
  const [projects, setProjects] = useState<ProjectChoice[]>([])
  const [canFinance, setCanFinance] = useState(false)
  // Kasa fiskalna (moduł włączany w Ustawieniach faktur): rodzaj „Sprzedaż z kasy” i karta dla Kasjera
  const myAccess = useCompanyAccess(activeCompany?.id)
  // „Dodaj też do Moje polisy”: uprawnienie „Polisy, pojazdy i leasingi”
  const canFleet = !!myAccess?.permissions.includes('fleet')
  const cashOn = myAccess?.modules?.cash_register === true
  const cashPerm = !!myAccess && (myAccess.permissions.includes('cash_reports') || (!myAccess.ownOnly && myAccess.view.invoices && (myAccess.permissions.includes('invoices') || myAccess.permissions.includes('documents'))))
  const canAddCash = cashOn && cashPerm
  // Kasjer bez dostępu do Faktur dodaje i poprawia raporty tutaj
  const cashierPanel = cashOn && !!myAccess?.permissions.includes('cash_reports') && (!!myAccess?.ownOnly || !myAccess?.view.invoices)
  // Pracownik (widzi tylko swoje dokumenty) nie układa teczek
  const viewOwnOnly = !!myAccess?.ownOnly
  // Protokół → faktura: kto wystawia faktury; „Przenieś do Protokołów”: moduł protokolantów (nie dla księgowej)
  const canInvoice = !!myAccess?.permissions.includes('invoices')
  const canSiteProtocols = canInvoice && moduleOn(myAccess, 'site_protocols') && !isCompanyAccountantRole(myAccess?.role)
  const docKinds = DOC_KINDS.filter(k => k.value !== 'cash_report' || canAddCash)
  const [linksDoc, setLinksDoc] = useState<DocRecord | null>(null)
  const [filterProject, setFilterProject] = useState<string>('')
  // Teczki: filtr („none” = bez teczki), okno przypisania i okno własnych teczek
  const [filterFolder, setFilterFolder] = useState<string>('')
  const [folderDoc, setFolderDoc] = useState<Document | null>(null)
  const [stampSource, setStampSource] = useState<StampSource | null>(null)
  // ⋯ → „Dodaj do kartoteki pracownika” (osoba z uprawnieniem „Kadry i płace”, moduł Kadry włączony)
  const [toWorker, setToWorker] = useState<ToWorkerSource | null>(null)
  const canHr = !!myAccess?.permissions.includes('hr') && moduleOn(myAccess, 'hr')
  const [manageFolders, setManageFolders] = useState(false)
  // ⋯ → „Co z tym zrobić? (MiSKA)”: okno akcji jak przy załączniku w Poczcie
  const [nextDoc, setNextDoc] = useState<string | null>(null)
  const docFolders = useDocumentFolders(activeCompany?.id)
  const [showFilters, setShowFilters] = useState(false)
  const activeFilterCount = [filterStatus, filterCategory, filterSource, filterProject, filterDateFrom, filterDateTo].filter(Boolean).length
  const [sortBy, setSortBy] = useState<SortKey>('doc_desc')
  // Domyślnie rodzaj rozpoznaje AI; lista rodzajów jest pod „Wybierz rodzaj ręcznie”
  const [docKind, setDocKind] = useState<string>('auto')
  const [manualKind, setManualKind] = useState(false)
  // Moje dokumenty → ⋯ → „Zmień rodzaj”
  const [retypeDoc, setRetypeDoc] = useState<Document | null>(null)
  const [retypeValue, setRetypeValue] = useState('other')
  useEffect(() => {
    if (docKind === 'cash_report' && !canAddCash) setDocKind('auto')
  }, [docKind, canAddCash])
  const { counts: docComments, reload: reloadDocComments } = useCommentCounts(activeCompany?.id, 'document')
  const [meta, setMeta] = useState(EMPTY_META)
  const setMetaField = <K extends keyof typeof EMPTY_META>(k: K, v: (typeof EMPTY_META)[K]) => setMeta(m => ({ ...m, [k]: v }))

  // Handle ?upload=1 parameter
  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    if (params.get('upload') === '1') {
      setShowUploadModal(true)
      // Clean URL
      window.history.replaceState({}, '', '/client/documents')
    }
  }, [])
  // „+ Dodaj” w dolnym pasku telefonu, gdy ta strona jest już otwarta
  useEffect(() => {
    const open = () => setShowUploadModal(true)
    window.addEventListener('documents:upload', open)
    return () => window.removeEventListener('documents:upload', open)
  }, [])

  // Pobierz dokumenty z bazy danych
  useEffect(() => {
    async function fetchDocuments() {
      if (!activeCompany) {
        setLoading(false)
        return
      }

      setLoading(true)
      try {
        // Spróbuj po company_id i po nazwie firmy
        const params = new URLSearchParams()
        if (activeCompany.id) params.set('companyId', activeCompany.id)
        if (activeCompany.name) params.set('companyName', activeCompany.name)

        const response = await fetch(`/api/documents?${params.toString()}`)
        const data = await response.json()

        if (data.success) {
          setDocuments(data.documents)
        } else {
          console.error('Failed to fetch documents:', data.error)
        }
      } catch (error) {
        console.error('Error fetching documents:', error)
      } finally {
        setLoading(false)
      }
    }

    fetchDocuments()
  }, [activeCompany])

  // Wgrane wyciągi bankowe (bez uprawnienia do finansów API zwraca 403 — wtedy po prostu ich nie pokazujemy)
  const loadStatements = async () => {
    if (!activeCompany?.id) return
    try {
      const res = await fetch(`/api/invoicing/bank/imports?company_id=${encodeURIComponent(activeCompany.id)}`)
      setCanFinance(res.ok)
      if (!res.ok) return setStatements([])
      const j = (await res.json()) as { imports: BankImport[] }
      setStatements(j.imports.map(i => importToDocument(i, activeCompany.id)))
    } catch {
      setStatements([])
    }
  }
  useEffect(() => {
    loadStatements()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeCompany?.id])

  // Dokumenty dodane w aplikacji (faktury spoza KSeF, paragony, polisy, notatki…)
  const loadRecords = async () => {
    if (!activeCompany?.id) return
    try {
      const res = await fetch(`/api/documents/list?companyId=${encodeURIComponent(activeCompany.id)}`)
      if (!res.ok) return setRecords([])
      const j = (await res.json()) as { documents: DocumentRow[] }
      const list = j.documents.map(rowToDocument)
      setRecords(list)
      setLinksDoc(cur => (cur ? list.find(d => d.id === cur.id)?.record ?? cur : cur))
    } catch {
      setRecords([])
    }
  }
  const loadProjects = async () => {
    if (!activeCompany?.id) return
    try {
      const res = await fetch(`/api/projects?company_id=${encodeURIComponent(activeCompany.id)}`)
      if (!res.ok) return setProjects([])
      const j = (await res.json()) as { projects: ProjectChoice[] }
      setProjects(j.projects.map(p => ({ id: p.id, name: p.name, status: p.status })))
    } catch {
      setProjects([])
    }
  }
  useEffect(() => {
    loadRecords()
    loadProjects()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeCompany?.id])

  const createProject = async (name: string): Promise<ProjectChoice> => {
    const res = await fetch('/api/projects', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ company_id: activeCompany?.id, name }),
    })
    const j = await res.json().catch(() => ({}))
    if (!res.ok || !j.project) {
      toast.error(j.error || 'Nie udało się dodać projektu')
      throw new Error(j.error || 'project')
    }
    const p = { id: j.project.id as string, name: j.project.name as string }
    setProjects(list => [p, ...list])
    toast.success(`Dodano projekt „${p.name}”`)
    return p
  }
  const patchRecord = async (id: string, body: Record<string, unknown>, ok: string) => {
    try {
      const res = await fetch(`/api/documents/${id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      const j = await res.json().catch(() => ({}))
      if (!res.ok || !j.success) throw new Error(j.error || 'Nie udało się zapisać')
      toast.success(ok)
      await loadRecords()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Nie udało się zapisać')
    }
  }
  // „Zatwierdź – wszystko OK” (lista i podgląd): zdejmuje „Do weryfikacji”, dokument zostaje bez zmian
  const confirmRecord = async (id: string) => {
    await patchRecord(id, { verification_status: 'ok' }, 'Zatwierdzono – dokument zostaje, ostrzeżenie zdjęte')
    setPreviewDoc(d => (d?.record && d.record.id === id ? { ...d, record: { ...d.record, verification: 'ok' } } : d))
  }
  // ⋯ → „Przenieś do firmy z NIP nabywcy”: na dokumencie jest identyfikator innej firmy tej osoby
  const moveToOwnCompany = async (id: string) => {
    try {
      const check = await fetch(`/api/documents/${id}/action`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'move_company', check: true }) })
      const c = await check.json().catch(() => ({}))
      if (!check.ok || !c.target) throw new Error(c.error || CM_T.ui.checkFailed)
      if (!window.confirm(CM_T.ui.confirm(c.target.name, c.target.nip))) return
      const res = await fetch(`/api/documents/${id}/action`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'move_company' }) })
      const j = await res.json().catch(() => ({}))
      if (!res.ok || !j.ok) throw new Error(j.error || CM_T.ui.failed)
      toast.success(CM_T.ui.done(j.companyName))
      await loadRecords()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : CM_T.ui.failed)
    }
  }
  // Plik z WhatsAppa, którego nie zapisano jako dokument (wiersz z rozmowy): usunięcie wiadomości z plikiem
  const deleteWhatsAppFile = async (id: string, name: string) => {
    if (!window.confirm(`Видалити файл «${name}», надісланий через WhatsApp? Він зникне з «Мої документи» та з історії розмови WhatsApp у застосунку.`)) return
    try {
      const res = await fetch(`/api/documents/whatsapp/${id}`, { method: 'DELETE' })
      const j = await res.json().catch(() => ({}))
      if (!res.ok || !j.success) throw new Error(j.error || 'Не вдалося видалити файл')
      setDocuments(ds => ds.filter(d => d.id !== id))
      toast.success('Файл із WhatsApp видалено')
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Не вдалося видалити файл')
    }
  }
  const deleteRecord = async (id: string, name: string): Promise<boolean> => {
    if (!window.confirm(`Usunąć dokument „${name}”? Plik zostanie usunięty na stałe.`)) return false
    try {
      const res = await fetch(`/api/documents/${id}`, { method: 'DELETE' })
      const j = await res.json().catch(() => ({}))
      if (!res.ok || !j.success) throw new Error(j.error || 'Nie udało się usunąć dokumentu')
      toast.success(j.removedObligations ? `Usunięto dokument i ${j.removedObligations} zobowiązań z niego odczytanych` : 'Usunięto dokument')
      await loadRecords()
      return true
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Nie udało się usunąć dokumentu')
      return false
    }
  }

  // Informacja podatkowa od księgowej, dodana wcześniej: odczyt kwot do zapłaty i dopasowanie przelewów
  const readTaxInfo = async (id: string, force = false): Promise<void> => {
    const t = toast.loading('Czytam informację podatkową…')
    try {
      const res = await fetch('/api/tax-obligations/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ company_id: activeCompany?.id, document_id: id, force }),
      })
      const j = await res.json().catch(() => ({}))
      toast.dismiss(t)
      if (res.status === 409 && j.mismatch) {
        toast.error(j.error, { duration: 15000, action: { label: 'Zapisz mimo to', onClick: () => void readTaxInfo(id, true) } })
        return
      }
      if (!res.ok) throw new Error(j.error || 'Nie udało się odczytać dokumentu')
      const items = (j.items ?? []) as { period: string; tax_type: string; amount: number }[]
      toast.success(
        `Do zapłaty: ${items.map(i => `${i.tax_type === 'PIT4' ? 'PIT-4' : i.tax_type} ${i.period.slice(5)}/${i.period.slice(0, 4)} ${money(i.amount, 'UAH')}`).join(', ')}.${j.matched ? ` Przypisano przelewy: ${j.matched}.` : ''}`,
        { duration: 10000 },
      )
      await loadRecords()
    } catch (e) {
      toast.dismiss(t)
      toast.error(e instanceof Error ? e.message : 'Nie udało się odczytać dokumentu')
    }
  }
  // ⋯ → „Przeanalizuj ponownie (AI)”: nowy odczyt zapisanego pliku (rodzaj, kwota, data, kontrahent)
  const [reanalyzing, setReanalyzing] = useState<string | null>(null)
  const reanalyzeRecord = async (id: string): Promise<void> => {
    if (reanalyzing) return
    setReanalyzing(id)
    const t = toast.loading(REANALYZE_TEXTS.busy)
    try {
      const res = await fetch(`/api/documents/${id}/reanalyze`, { method: 'POST' })
      const j = await res.json().catch(() => ({}))
      toast.dismiss(t)
      if (!res.ok || !j.success) throw new Error(j.error || REANALYZE_TEXTS.error)
      if (j.read_failed) toast.error(REANALYZE_TEXTS.stillFailed, { duration: 10000 })
      else toast.success(j.message || REANALYZE_TEXTS.done, { duration: 9000 })
      if (j.warning) toast.warning(j.warning, { duration: 12000 })
      await loadRecords()
    } catch (e) {
      toast.dismiss(t)
      toast.error(e instanceof Error ? e.message : REANALYZE_TEXTS.error)
    } finally {
      setReanalyzing(null)
    }
  }
  // ⋯ → „Wystaw fakturę na podstawie” (protokół / inny dokument) → szkic faktury sprzedaży do sprawdzenia
  const [invoicing, setInvoicing] = useState<string | null>(null)
  const invoiceFromDoc = async (doc: Document) => {
    if (invoicing || !doc.record) return
    setInvoicing(doc.record.id)
    const t = toast.loading('AI czyta protokół i przygotowuje szkic faktury…')
    try {
      const r = await invoiceFromDocument(doc.record.id)
      toast.dismiss(t)
      toast.success(r.existing ? 'Szkic faktury z tego dokumentu już jest – otwieram go' : 'Szkic faktury gotowy – sprawdź dane i kliknij „Wystaw”')
      rememberListScroll(DOCS_SCROLL_KEY)
      router.push(withBack(`/invoices/sales/${r.invoiceId}`))
    } catch (e) {
      toast.dismiss(t)
      toast.error((e as Error).message, { duration: 10000 })
      await loadRecords()
    } finally {
      setInvoicing(null)
    }
  }
  // ⋯ → „Przenieś do Protokołów”
  const [moveDoc, setMoveDoc] = useState<{ id: string; name: string } | null>(null)
  const projectName = (id: string | null | undefined) => (id ? projects.find(p => p.id === id)?.name ?? 'Projekt' : null)

  const openStatement = (doc: Document) => {
    if (doc.bank) router.push(`/invoices/bank?import=${doc.bank.importId}&filter=all`)
  }


  // Link z powiadomienia o komentarzu: /client/documents?doc=<id> otwiera podgląd dokumentu
  const docParamDone = useRef(false)
  useEffect(() => {
    if (docParamDone.current || loading) return
    const want = new URLSearchParams(window.location.search).get('doc')
    if (!want) return
    const found = [...documents, ...records].find(d => d.id === want)
    if (found) {
      docParamDone.current = true
      setPreviewDoc(found)
    }
  }, [loading, documents, records])

  if (!activeCompany) {
    return (
      <div className="flex items-center justify-center h-[60vh]">
        <div className="text-center">
          <Building2 className="h-12 w-12 mx-auto text-muted-foreground mb-4" />
          <h2 className="text-xl font-semibold mb-2">Brak aktywnej firmy</h2>
          <p className="text-muted-foreground">Wybierz firmę z górnego paska</p>
        </div>
      </div>
    )
  }

  // Filter by search query and filters
  // Dokumenty ZUS i urzędów są w «Податки та ЄСВ»
  const toVerifyCount = records.filter(d => d.record?.verification === 'to_verify' && !d.record?.taxAuthority).length
  // Dokumenty ZUS i urzędów są też w «Податки та ЄСВ», ale zostają na liście (z oznaczeniem)
  const allDocuments = [...documents, ...records, ...statements]
  const folderOf = (d: Document) =>
    effectiveFolder({
      folderKey: d.folderKey,
      type: d.record?.type ?? d.category,
      policyId: d.record?.policyId,
      taxAuthority: d.record?.taxAuthority,
      hasInvoiceLink: !!d.record?.invoiceLink,
      bank: !!d.bank,
    })
  const folderCounts = new Map<string, number>()
  for (const d of allDocuments) {
    const k = folderOf(d)?.key ?? 'none'
    folderCounts.set(k, (folderCounts.get(k) ?? 0) + 1)
  }
  const folderChips = [
    ...FIXED_FOLDERS.map(f => ({ key: f.key, label: f.label })),
    ...docFolders.folders.map(f => ({ key: customFolderKey(f.id), label: f.name })),
  ].filter(f => (folderCounts.get(f.key) ?? 0) > 0 || f.key.startsWith('f:') || filterFolder === f.key)
  const sortValue = (d: Document) => (sortBy.startsWith('doc') ? `${docDateOf(d)}|${d.created_at}` : d.created_at)
  const filteredDocuments = allDocuments.filter(doc => {
    const matchesSearch = 
      doc.file_name.toLowerCase().includes(searchQuery.toLowerCase()) ||
      doc.category.toLowerCase().includes(searchQuery.toLowerCase()) ||
      (doc.message_body && doc.message_body.toLowerCase().includes(searchQuery.toLowerCase())) ||
      (!!doc.record?.counterparty && doc.record.counterparty.toLowerCase().includes(searchQuery.toLowerCase()))
    
    const matchesStatus =
      !filterStatus || (filterStatus === 'to_verify' ? doc.status === 'to_verify' || doc.record?.verification === 'to_verify' : doc.status === filterStatus)
    const matchesCategory = !filterCategory || doc.category === filterCategory
    const matchesSource = !filterSource || doc.source === filterSource
    const matchesProject =
      !filterProject || (filterProject === 'none' ? !doc.record?.projectId : doc.record?.projectId === filterProject)
    const matchesFolder = !filterFolder || (folderOf(doc)?.key ?? 'none') === filterFolder
    
    let matchesDate = true
    if (filterDateFrom || filterDateTo) {
      // Filtr dat dotyczy daty dokumentu (okres wyciągu, data wystawienia), a bez niej daty dodania
      const docDate = new Date(docDateOf(doc))
      if (filterDateFrom) {
        const fromDate = new Date(filterDateFrom)
        matchesDate = matchesDate && docDate >= fromDate
      }
      if (filterDateTo) {
        const toDate = new Date(filterDateTo)
        toDate.setHours(23, 59, 59, 999)
        matchesDate = matchesDate && docDate <= toDate
      }
    }
    
    return matchesSearch && matchesStatus && matchesCategory && matchesSource && matchesProject && matchesFolder && matchesDate
  }).sort((a, b) => (sortBy.endsWith('desc') ? sortValue(b).localeCompare(sortValue(a)) : sortValue(a).localeCompare(sortValue(b))))

  const statusLabel = (status: string) =>
    ({
      processed: 'Przetworzony',
      pending: 'Oczekuje',
      identified: 'Rozpoznany',
      received_from_whatsapp: 'Odebrany z WhatsApp',
      ...FLOW_STATUS_LABELS,
    } as Record<string, string>)[status] ?? status

  const getStatusBadge = (status: string) => {
    // Statusy przepływu do księgowej: Otrzymany, Do weryfikacji, Wymaga wyjaśnienia, Zatwierdzony, Zaksięgowany, Odrzucony
    if (isFlowStatus(status)) return <FlowStatusBadge status={status} />
    switch (status) {
      case 'processed':
        return <Badge className="bg-green-100 text-green-700">Przetworzony</Badge>
      case 'pending':
        return <Badge className="bg-yellow-100 text-yellow-700">Oczekuje</Badge>
      case 'rejected':
        return <Badge className="bg-red-100 text-red-700">Odrzucony</Badge>
      case 'identified':
        return <Badge className="bg-blue-100 text-blue-700">Rozpoznany</Badge>
      case 'received':
        return <Badge className="bg-blue-100 text-blue-700">Przyjęty</Badge>
      case 'received_from_whatsapp':
        return <Badge className="bg-green-100 text-green-700">Odebrany z WhatsApp</Badge>
      default:
        return <Badge variant="outline">{status}</Badge>
    }
  }

  const getCategoryLabel = (category: string) => {
    const categories: Record<string, string> = {
      'invoice': 'Faktura',
      'receipt': 'Paragon',
      'contract': 'Umowa',
      'protocol': 'Protokół',
      license: LT.categoryLabel,
      'other': 'Inne',
      'unknown': 'Nieznany',
      'bank_statement': 'Wyciąg bankowy',
      'policy': 'Polisa',
      'note': 'Notatka',
      'sales_invoice': 'Faktura sprzedaży',
      'cost_invoice': 'Faktura kosztowa',
      'non_accounting': 'Nie do księgowania',
      'cash_report': 'Raport z kasy',
    }
    return categories[category] || category
  }

  const getSourceIcon = (source: string, category?: string) => {
    if (source === 'whatsapp') {
      return <MessageSquare className="h-4 w-4 text-green-600" />
    }
    if (source === 'email') {
      return <Mail className="h-4 w-4 text-sky-600" />
    }
    if (source === 'bank') {
      return <Landmark className="h-4 w-4 text-blue-600" />
    }
    if (category === 'note') return <StickyNote className="h-4 w-4 text-amber-600" />
    if (category === 'policy') return <ShieldCheck className="h-4 w-4 text-indigo-600" />
    if (category === 'license') return <BadgeCheck className="h-4 w-4 text-emerald-600" />
    return <FileText className="h-4 w-4 text-muted-foreground" />
  }

  const openPreview = (doc: Document) => {
    if (doc.bank) return openStatement(doc)
    setPreviewDoc(doc)
    setImageZoom(100)
    setImageRotation(0)
    setImageError(false)
  }

  // Akcje w podglądzie dokumentu: „Dodaj do kosztów”, „Przekaż do…”, „Odrzuć” / „Przywróć”, „Usuń”
  const [docAction, setDocAction] = useState<string | null>(null)
  const [forwardOpen, setForwardOpen] = useState(false)
  const [forwardPeople, setForwardPeople] = useState<{ id: string; name: string; role: string }[] | null>(null)
  const [forwardTo, setForwardTo] = useState('')
  const [forwardNote, setForwardNote] = useState('')

  const docActionCall = async (id: string, body: Record<string, unknown>) => {
    const res = await fetch(`/api/documents/${id}/action`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
    const j = await res.json().catch(() => ({}))
    if (!res.ok) throw new Error(j.error || 'Nie udało się.')
    return j as { invoiceId?: string; status?: string }
  }
  const previewToCost = async (doc: Document) => {
    setDocAction('to_cost')
    try {
      const j = await docActionCall(doc.id, { action: 'to_cost' })
      toast.success('Dodano do kosztów. Jest w Faktury → Zakupy, do opisu.')
      if (j.invoiceId) {
        rememberListScroll(DOCS_SCROLL_KEY)
        router.push(withBack(`/ksef/${j.invoiceId}?from=invoices`))
      }
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setDocAction(null)
    }
  }
  const previewReject = async (doc: Document) => {
    const reject = doc.status !== 'rejected'
    setDocAction('reject')
    try {
      const j = await docActionCall(doc.id, { action: reject ? 'reject' : 'restore' })
      setPreviewDoc(d => (d && d.id === doc.id ? { ...d, status: j.status ?? d.status } : d))
      toast.success(reject ? 'Odrzucono dokument. Zostaje w Moich dokumentach ze statusem „Odrzucony”.' : 'Przywrócono dokument.')
      await loadRecords()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setDocAction(null)
    }
  }
  const openForward = async (doc: Document) => {
    setForwardOpen(o => !o)
    if (forwardPeople) return
    try {
      const res = await fetch(`/api/documents/${doc.id}/action`)
      const j = await res.json().catch(() => ({}))
      setForwardPeople(j.people ?? [])
    } catch {
      setForwardPeople([])
    }
  }
  const sendForward = async (doc: Document) => {
    if (!forwardTo) return
    setDocAction('forward')
    try {
      await docActionCall(doc.id, { action: 'forward', userId: forwardTo, note: forwardNote })
      const who = forwardPeople?.find(p => p.id === forwardTo)?.name ?? 'wybranej osoby'
      toast.success(`Przekazano do: ${who}. Dostanie powiadomienie w dzwonku.`)
      setForwardOpen(false)
      setForwardTo('')
      setForwardNote('')
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setDocAction(null)
    }
  }

  const closePreview = () => {
    setForwardOpen(false)
    setForwardTo('')
    setForwardNote('')
    setPreviewDoc(null)
    setImageZoom(100)
    setImageRotation(0)
    setImageError(false)
  }

  const handleFileSelect = (files: FileList | File[] | null) => {
    if (!files) return
    // Typ z rozszerzenia, gdy przeglądarka (Safari przy przeciąganiu) poda pusty
    let list = Array.from(files).map(f => withEffectiveMime(f))
    if (!list.length) return
    if (isNote) list = list.slice(0, 1)
    // ZIP z fakturami (np. „Pobierz ZIP” z fakturowo.pl) to historia faktur: otwieramy import z innego programu
    if (list.some(isZipFile)) {
      handOverToImport(list.filter(f => isZipFile(f) || /\.pdf$/i.test(f.name)))
      toast.info('ZIP z fakturami otwieram w imporcie historii faktur')
      router.push(IMPORT_PATH)
      return
    }
    setUploadedFiles(list)
    // Pliki wyglądające na wyciąg (MT940, camt, CSV, „Wyciag_…pdf”, „Zestawienie operacji…”) od razu ustawiają rodzaj
    // „Wyciąg bankowy”. Rodzaju wybranego przez użytkownika nigdy nie zmieniamy z powrotem.
    if (list.some(looksLikeStatement)) {
      setDocKind('bank_statement')
      setManualKind(true)
    }
  }
  const uploadDrop = useFileDrop(files => handleFileSelect(files), { disabled: uploading })

  /** Domyślny rachunek firmy — dla CSV bez numeru rachunku w pliku (jak na stronie Wyciągi bankowe). */
  const defaultAccount = async () => {
    if (statementAccount !== null || !activeCompany) return statementAccount
    try {
      const res = await fetch(`/api/invoicing/settings?company_id=${encodeURIComponent(activeCompany.id)}`)
      const j = await res.json()
      const accs = (j.bank_accounts ?? []) as { id: string; is_default: boolean }[]
      const id = (accs.find(a => a.is_default) ?? accs[0])?.id ?? ''
      setStatementAccount(id)
      return id
    } catch {
      return ''
    }
  }

  /** Import wyciągów: MT940/camt/CSV od razu, PDF przez podgląd. Zwraca pliki, które nie są wyciągami. */
  const importStatements = async (files: File[]): Promise<File[]> => {
    if (!activeCompany) return files
    const rest: File[] = []
    const account = await defaultAccount()
    for (const file of files) {
      if (!isPdf(file) && !STATEMENT_EXT.test(file.name)) {
        rest.push(file)
        continue
      }
      const r = await sendStatement(file, activeCompany.id, account || null)
      if ('error' in r) toast.error(`${file.name}: ${r.error}`)
      else if ('preview' in r) setPreviews(p => [...p, r.preview])
      else {
        announceImport(file.name, r.result)
      }
    }
    await loadStatements()
    return rest
  }

  const resetUpload = () => {
    setShowUploadModal(false)
    setUploadedFiles([])
    setDocKind('auto')
    setManualKind(false)
    setMeta(EMPTY_META)
  }

  /** Jeden dokument (plik albo notatka bez pliku) z danymi z formularza. */
  const uploadDocument = async (file: File | null) => {
    if (!activeCompany) return
    const formData = new FormData()
    if (file) await appendUploadFile(formData, activeCompany.id, file)
    formData.append('companyId', activeCompany.id)
    formData.append('documentType', docKind)
    // Przy kilku plikach nazwa, kwota, data i dane polisy są różne dla każdego — odczyta je AI z pliku
    const single = uploadedFiles.length <= 1
    if (single && meta.name.trim()) formData.append('documentName', meta.name.trim())
    if (meta.description.trim()) formData.append('description', meta.description.trim())
    if (single && meta.amount.trim()) formData.append('amount', meta.amount.trim())
    if (single && meta.docDate) formData.append('docDate', meta.docDate)
    if (single && meta.counterparty.trim()) formData.append('counterparty', meta.counterparty.trim())
    if (meta.projectId) formData.append('projectId', meta.projectId)
    if (docKind === 'policy' && meta.addToPolicies && canFleet) {
      formData.append('addToPolicies', '1')
      if (single) {
        formData.append('policyNumber', meta.policyNumber.trim())
        formData.append('insurerName', meta.insurerName.trim())
        formData.append('policyStart', meta.policyStart)
        formData.append('policyEnd', meta.policyEnd)
      }
    }
    const response = await fetch('/api/documents/upload', { method: 'POST', body: formData })
    const data = await response.json().catch(() => ({}))
    if (!response.ok || !data.success) throw new Error(data.error || (response.status === 413 ? tooBigMessage(file?.name ?? 'Dokument') : 'Nie udało się przesłać dokumentu'))
    if (data.warning) toast.warning(data.warning)
    if (data.policyMessage) toast.success(data.policyMessage)
    const d = data.document as DocumentRow | undefined
    const ti = data.taxInfo as { items: { period: string; tax_type: string; amount: number }[]; matched: number } | null | undefined
    if (data.duplicate) {
      toast.info(data.message, { duration: 12000 })
      return
    }
    const cash = data.cash as { saved: number; duplicates: number; gross: number; months: string[]; error: string | null } | null | undefined
    if (cash) {
      const where = cash.months.map(m => `${m.slice(5)}/${m.slice(0, 4)}`).join(', ')
      if (cash.saved) toast.success(`${d?.file_name ?? 'Raport'}: sprzedaż z kasy ${money(cash.gross, 'UAH')} za ${where}. Sprawdź kwoty w Faktury → Sprzedaż.`, { duration: 10000 })
      if (cash.duplicates) toast.info(`${d?.file_name ?? 'Raport'}: ${cash.duplicates === 1 ? 'ten raport już był zapisany' : `${cash.duplicates} raporty już były zapisane`}, nie dodano drugi raz.`)
      if (cash.error) toast.warning(`${d?.file_name ?? 'Raport'}: ${cash.error} Skan jest w dokumentach, kwoty dodasz w Faktury → Sprzedaż → Sprzedaż z kasy.`, { duration: 12000 })
      return
    }
    if (ti?.items?.length) {
      toast.success(
        `${d?.file_name ?? 'Dokument'}: informacja podatkowa od księgowej, jest w „Moje dokumenty” i w «Податки та ЄСВ». Do zapłaty: ${ti.items
          .map(i => `${i.tax_type === 'PIT4' ? 'PIT-4' : i.tax_type} ${i.period.slice(5)}/${i.period.slice(0, 4)} ${money(i.amount, 'UAH')}`)
          .join(', ')}.${ti.matched ? ` Przypisano przelewy z wyciągu: ${ti.matched}.` : ''}`,
        { duration: 10000 },
      )
    } else if (d?.tax_authority) toast.info(`${d.file_name}: dokument ${d.tax_authority === 'zus' ? 'ЄСВ' : 'податкової'}, jest na liście z oznaczeniem „Podatki” i w sekcji «Податки та ЄСВ»`)
    if (d?.verification_status === 'to_verify') toast.warning(`${d.file_name}: do weryfikacji. ${d.verification_note ?? ''}`)
    // Rodzaj rozpoznany przez AI: mówimy jaki i gdzie go poprawić
    if (docKind === 'auto' && d?.document_type) {
      toast.info(`${d.file_name}: rozpoznano – ${getCategoryLabel(String(d.document_type))}. Inny rodzaj? Menu ⋯ przy dokumencie → „Zmień rodzaj”.`, { duration: 8000 })
    }
  }

  const isNote = docKind === 'note'
  const multiFile = uploadedFiles.length > 1
  const isStatement = docKind === 'bank_statement'
  const isCash = docKind === 'cash_report'
  const canSubmit = uploadedFiles.length > 0 || (isNote && (meta.name.trim() || meta.description.trim()))

  const handleUpload = async () => {
    if (!canSubmit || !activeCompany) return

    setUploading(true)
    try {
      if (isStatement) {
        const rest = await importStatements(uploadedFiles)
        if (rest.length) toast.error(`Te pliki nie wyglądają na wyciągi: ${rest.map(f => f.name).join(', ')}. Wybierz dla nich inny rodzaj dokumentu.`)
        resetUpload()
        return
      }
      if (!uploadedFiles.length) {
        await uploadDocument(null)
        toast.success('Notatka zapisana')
      } else {
        // Błąd jednego pliku nie przerywa pozostałych. W oknie zostają tylko pliki, których nie udało się wysłać –
        // ponowne „Wyślij dokumenty” nie dubluje tych, które już są zapisane.
        const failed: File[] = []
        for (const file of uploadedFiles) {
          try {
            await uploadDocument(file)
          } catch (e) {
            failed.push(file)
            toast.error(`${file.name}: ${e instanceof Error ? e.message : 'nie udało się przesłać'}`, { duration: 10000 })
          }
        }
        const ok = uploadedFiles.length - failed.length
        if (ok) toast.success(`Przesłano ${ok} z ${uploadedFiles.length} ${uploadedFiles.length === 1 ? 'pliku' : 'plików'}`)
        if (failed.length) {
          setUploadedFiles(failed)
          await loadRecords()
          return
        }
      }
      resetUpload()
      await loadRecords()
    } catch (error) {
      console.error('Upload error:', error)
      toast.error(error instanceof Error ? error.message : 'Nie udało się przesłać dokumentu')
    } finally {
      setUploading(false)
    }
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center h-[60vh]">
        <div className="text-center">
          <Loader2 className="h-12 w-12 mx-auto text-muted-foreground mb-4 animate-spin" />
          <h2 className="text-xl font-semibold mb-2">Ładowanie dokumentów...</h2>
        </div>
      </div>
    )
  }

  return (
    <div className="space-y-6">
      <DocumentsPageTabs />
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground">
            {viewMode === 'accountant' ? 'Dokumenty firmy' : 'Moje dokumenty'}
          </h1>
        </div>
        
        {/* Na telefonie dodawanie jest pod „+” w dolnym pasku */}
        <Button onClick={() => setShowUploadModal(true)} className="max-md:hidden">
          <Upload className="h-4 w-4 mr-2" />
          Dodaj dokument
        </Button>
      </div>

      {cashierPanel && <CashierCard key={`k-${activeCompany.id}`} companyId={activeCompany.id} />}

      {viewMode !== 'accountant' && <EmailInboxCard key={`e-${activeCompany.id}`} companyId={activeCompany.id} className="" openEmailId={openEmailId} hideAddress />}

      {toVerifyCount > 0 && (
        <div className="flex flex-col gap-2">
          {toVerifyCount > 0 && (
            <button
              type="button"
              onClick={() => setFilterStatus('to_verify')}
              className="flex items-center gap-2 rounded-md border border-red-200 bg-red-50 p-3 text-left text-sm text-red-800 transition-colors hover:bg-red-100 hover:border-red-300 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300 dark:hover:bg-red-950/70"
            >
              <AlertTriangle className="h-4 w-4 shrink-0" />
              {toVerifyCount === 1 ? '1 dokument wymaga' : `${toVerifyCount} dokumenty wymagają`} sprawdzenia, czy dotyczy firmy {activeCompany.name}. Pokaż
            </button>
          )}
        </div>
      )}

      {/* Filters & Search */}
      <Card>
        <CardContent className="pt-6">
          <div className="flex flex-col gap-4">
            <div className="flex flex-row gap-2 md:gap-4">
              <div className="relative flex-1">
                <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                <Input
                  placeholder="Szukaj dokumentów..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="pl-10"
                />
              </div>
              {/* Telefon: filtry schowane pod jednym przyciskiem */}
              <Button type="button" variant="outline" className="shrink-0 gap-1.5 md:hidden" onClick={() => setShowFilters(v => !v)} aria-expanded={showFilters}>
                <SlidersHorizontal className="h-4 w-4" />
                Filtry{activeFilterCount > 0 ? ` (${activeFilterCount})` : ''}
              </Button>
            </div>
            
            {/* Active Filters */}
            <div className={`${showFilters ? 'grid' : 'hidden'} grid-cols-2 gap-2 md:flex md:flex-row md:flex-wrap md:gap-3 [&>*]:min-w-0`}>
              <select 
                value={filterStatus}
                onChange={(e) => setFilterStatus(e.target.value)}
                className="px-3 py-2 rounded-md border bg-background text-sm"
              >
                <option value="">Wszystkie statusy</option>
                <option value="to_verify">Do weryfikacji</option>
                {/* Statusy, które mają dokumenty na liście (np. „Przyjęty”), plus wybrany filtr */}
                {Array.from(new Set([...allDocuments.map(d => d.status), ...(filterStatus && filterStatus !== 'to_verify' ? [filterStatus] : [])]))
                  .filter(s => !!s && s !== 'to_verify')
                  .sort((a, b) => statusLabel(a).localeCompare(statusLabel(b), 'pl'))
                  .map(s => (
                    <option key={s} value={s}>{statusLabel(s)}</option>
                  ))}
              </select>

              <select 
                value={filterCategory}
                onChange={(e) => setFilterCategory(e.target.value)}
                className="px-3 py-2 rounded-md border bg-background text-sm"
              >
                <option value="">Wszystkie kategorie</option>
                <option value="invoice">Faktura</option>
                <option value="receipt">Paragon</option>
                <option value="contract">Umowa</option>
                <option value="policy">Polisa</option>
                <option value="note">Notatka</option>
                <option value="bank_statement">Wyciąg bankowy</option>
                <option value="other">Inne</option>
              </select>

              <select 
                value={filterSource}
                onChange={(e) => setFilterSource(e.target.value)}
                className="px-3 py-2 rounded-md border bg-background text-sm"
              >
                <option value="">Wszystkie źródła</option>
                <option value="whatsapp">WhatsApp</option>
                <option value="upload">Dodane ręcznie</option>
                <option value="bank">Wyciągi z banku</option>
              </select>

              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as SortKey)}
                className="px-3 py-2 rounded-md border bg-background text-sm"
                aria-label="Sortowanie"
              >
                {SORTS.map(o => (
                  <option key={o.value} value={o.value}>{o.label}</option>
                ))}
              </select>

              {projects.length > 0 && (
                <SearchableSelect
                  aria-label="Filtr projektu"
                  value={filterProject}
                  onChange={v => setFilterProject(v)}
                  placeholder="Wszystkie projekty"
                  searchPlaceholder="Szukaj projektu…"
                  emptyText="Brak projektu o takiej nazwie"
                  className="h-auto w-auto max-w-[16rem] px-3 py-2"
                  options={[
                    { value: '', label: 'Wszystkie projekty', pinned: true },
                    { value: 'none', label: 'Bez projektu', pinned: true },
                    ...sortByName(projects).map(p => ({ value: p.id, label: p.name })),
                  ]}
                />
              )}

              <input 
                type="date"
                value={filterDateFrom}
                onChange={(e) => setFilterDateFrom(e.target.value)}
                className="px-3 py-2 rounded-md border bg-background text-sm"
                placeholder="Od"
              />

              <input 
                type="date"
                value={filterDateTo}
                onChange={(e) => setFilterDateTo(e.target.value)}
                className="px-3 py-2 rounded-md border bg-background text-sm"
                placeholder="Do"
              />

              {(filterStatus || filterCategory || filterSource || filterProject || filterDateFrom || filterDateTo) && (
                <Button 
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setFilterStatus('')
                    setFilterCategory('')
                    setFilterSource('')
                    setFilterProject('')
                    setFilterDateFrom('')
                    setFilterDateTo('')
                  }}
                >
                  Wyczyść filtry
                </Button>
              )}
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Documents Table */}
      <Card>
        <CardContent className="pt-6">
          {/* Teczki: każdy dokument w jakiejś teczce; przypisane na zielono, bez teczki na żółto */}
          <div className="mb-4 flex flex-wrap items-center gap-1.5">
            <span className="mr-1 text-sm font-medium">Teczki:</span>
            <button
              type="button"
              onClick={() => setFilterFolder('')}
              className={`rounded-full border px-2.5 py-0.5 text-xs transition-colors ${!filterFolder ? 'border-primary bg-primary text-primary-foreground' : 'hover:bg-muted'}`}
            >
              Wszystkie {allDocuments.length}
            </button>
            {(folderCounts.get('none') ?? 0) > 0 && (
              <button
                type="button"
                onClick={() => setFilterFolder(filterFolder === 'none' ? '' : 'none')}
                className={`rounded-full border px-2.5 py-0.5 text-xs transition-colors ${filterFolder === 'none' ? 'border-amber-500 bg-amber-500 text-white' : 'border-amber-400 text-amber-800 hover:bg-amber-50 dark:text-amber-300 dark:hover:bg-amber-950/40'}`}
                title="Dokumenty, które nie są jeszcze w żadnej teczce"
              >
                Bez teczki {folderCounts.get('none')}
              </button>
            )}
            {folderChips.map(f => (
              <button
                key={f.key}
                type="button"
                onClick={() => setFilterFolder(filterFolder === f.key ? '' : f.key)}
                className={`rounded-full border px-2.5 py-0.5 text-xs transition-colors ${filterFolder === f.key ? 'border-emerald-600 bg-emerald-600 text-white' : 'border-emerald-300 text-emerald-800 hover:bg-emerald-50 dark:text-emerald-300 dark:hover:bg-emerald-950/40'}`}
              >
                {f.label} {folderCounts.get(f.key) ?? 0}
              </button>
            ))}
            {docFolders.ready && !viewOwnOnly && (
              <button type="button" onClick={() => setManageFolders(true)} className="rounded-full border border-dashed px-2.5 py-0.5 text-xs text-muted-foreground hover:bg-muted">
                + Własne teczki
              </button>
            )}
          </div>
          {filteredDocuments.length === 0 ? (
            <div className="text-center py-12">
              <FileText className="h-12 w-12 mx-auto text-muted-foreground mb-4" />
              <h3 className="text-lg font-medium mb-2">Brak dokumentów</h3>
              <p className="text-muted-foreground mb-4">
                Nie znaleziono dokumentów dla tej firmy
              </p>
              <Button asChild>
                <a href="/client/documents?upload=1">
                  <Upload className="h-4 w-4 mr-2" />
                  Dodaj pierwszy dokument
                </a>
              </Button>
            </div>
          ) : (
            <StickyXScroll>
            {/* Zwarta tabela: mniejsze odstępy i zawijane długie nazwy, żeby Status i Akcje mieściły się bez przewijania */}
            <Table containerClassName="overflow-visible" className="text-[13px] [&_td]:px-2 [&_th]:px-2 [&_th]:tracking-normal">
              <TableHeader>
                <TableRow>
                  <TableHead className="w-8" title="Źródło">Źr.</TableHead>
                  <TableHead>Nazwa / Opis</TableHead>
                  <TableHead>Kategoria</TableHead>
                  <TableHead>Teczka</TableHead>
                  <TableHead>
                    <button type="button" className="hover:text-foreground" title="Sortuj po dacie dokumentu" onClick={() => setSortBy(sortBy === 'doc_desc' ? 'doc_asc' : 'doc_desc')}>
                      Dotyczy {sortBy === 'doc_desc' ? '↓' : sortBy === 'doc_asc' ? '↑' : <span className="opacity-40">↕</span>}
                    </button>
                  </TableHead>
                  <TableHead>
                    <button type="button" className="hover:text-foreground" title="Sortuj po dacie dodania" onClick={() => setSortBy(sortBy === 'added_desc' ? 'added_asc' : 'added_desc')}>
                      Dodano {sortBy === 'added_desc' ? '↓' : sortBy === 'added_asc' ? '↑' : <span className="opacity-40">↕</span>}
                    </button>
                  </TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right"><span className="sr-only">Akcje</span></TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filteredDocuments.map((doc) => (
                  <TableRow 
                    key={doc.id} 
                    className={`cursor-pointer ${doc.record?.verification === 'to_verify' ? 'bg-red-50 hover:bg-red-100/70 dark:bg-red-950/30 dark:hover:bg-red-950/50' : ''}`}
                    onClick={() => openPreview(doc)}
                  >
                    <TableCell>
                      {getSourceIcon(doc.source, doc.category)}
                    </TableCell>
                    <TableCell className="min-w-[200px] max-w-[340px] whitespace-normal font-medium">
                      <div className="flex flex-col">
                        <span className="flex flex-wrap items-center gap-1.5 break-words [overflow-wrap:anywhere]">
                          {doc.file_name}
                          {doc.eSign && (
                            <a
                              href={doc.eSign.url ?? undefined}
                              target="_blank"
                              rel="noopener"
                              onClick={e => e.stopPropagation()}
                              title={`${ST.eSign.badgeTitle(doc.eSign.count, doc.eSign.at ? new Date(doc.eSign.at).toLocaleString(ST.locale, { dateStyle: 'short', timeStyle: 'short' }) : '')} – ${ST.eSign.downloadSigned}`}
                              className="inline-flex items-center gap-1 rounded-full border border-emerald-600 bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-emerald-700 hover:bg-emerald-100 dark:bg-emerald-950/40 dark:text-emerald-300"
                            >
                              <FileSignature className="h-3 w-3" />
                              {ST.eSign.badge}
                            </a>
                          )}
                          <CommentCount counts={docComments[doc.id]} />
                        </span>
                        {doc.message_body && (
                          <span className="text-xs text-muted-foreground truncate max-w-[200px]">
                            {doc.message_body}
                          </span>
                        )}
                        {doc.record?.verification === 'to_verify' && (
                          <span className="mt-1 flex items-start gap-1 text-xs font-normal text-red-700 dark:text-red-400" title={doc.record.verificationNote ?? undefined}>
                            <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" />
                            <span className="line-clamp-2 max-w-[360px]">Do weryfikacji: {doc.record.verificationNote || 'nie widać, czy dotyczy firmy'}</span>
                          </span>
                        )}
                        {doc.record?.verification === 'to_verify' && (
                          <button
                            type="button"
                            className="mt-1 inline-flex w-fit items-center gap-1 rounded border border-emerald-600 px-1.5 py-0.5 text-xs font-medium text-emerald-700 hover:bg-emerald-50 dark:text-emerald-400 dark:hover:bg-emerald-950/40"
                            onClick={e => {
                              e.stopPropagation()
                              void confirmRecord(doc.record!.id)
                            }}
                          >
                            <CheckCircle2 className="h-3 w-3" />
                            Zatwierdź – wszystko OK
                          </button>
                        )}
                        {doc.record?.verification === 'to_verify' && doc.file_url && doc.category !== 'note' && doc.category !== 'cash_report' && (
                          <button
                            type="button"
                            className="mt-1 inline-flex w-fit items-center gap-1 text-xs font-medium text-primary hover:underline disabled:opacity-50"
                            disabled={reanalyzing === doc.record.id}
                            onClick={e => {
                              e.stopPropagation()
                              void reanalyzeRecord(doc.record!.id)
                            }}
                          >
                            {reanalyzing === doc.record.id ? <Loader2 className="h-3 w-3 animate-spin" /> : <Sparkles className="h-3 w-3" />}
                            {REANALYZE_TEXTS.label}
                          </button>
                        )}
                        {doc.category === 'protocol' && canInvoice && canMakeInvoiceFrom(doc) && (
                          <button
                            type="button"
                            className="mt-1 inline-flex w-fit items-center gap-1 text-xs font-medium text-primary hover:underline disabled:opacity-50"
                            disabled={invoicing === doc.record?.id}
                            onClick={e => {
                              e.stopPropagation()
                              void invoiceFromDoc(doc)
                            }}
                          >
                            {invoicing === doc.record?.id ? <Loader2 className="h-3 w-3 animate-spin" /> : <Receipt className="h-3 w-3" />}
                            Wystaw fakturę z protokołu
                          </button>
                        )}
                        {doc.record && (
                          <span className="mt-1 flex flex-wrap items-center gap-1.5 text-xs font-normal">
                            {doc.record.taxAuthority && (
                              <Badge
                                className="cursor-pointer gap-1 bg-violet-100 font-normal text-violet-800 hover:bg-violet-200 dark:bg-violet-500/15 dark:text-violet-300"
                                title="Otwórz «Податки та ЄСВ»"
                                onClick={e => {
                                  e.stopPropagation()
                                  router.push('/client/taxes')
                                }}
                              >
                                <Calculator className="h-3 w-3" />
                                Podatki: {doc.record.taxAuthority === 'zus' ? 'ZUS' : 'urząd'}
                              </Badge>
                            )}
                            {doc.record.invoiceLink && (
                              <Badge
                                variant="outline"
                                className={`gap-1 font-normal ${doc.record.invoiceLink.muted ? 'text-muted-foreground' : 'border-amber-400 text-amber-800 dark:text-amber-300'} ${doc.record.invoiceLink.href ? 'cursor-pointer' : ''}`}
                                onClick={e => {
                                  if (!doc.record?.invoiceLink?.href) return
                                  e.stopPropagation()
                                  const href = doc.record.invoiceLink.href
                                  // Dokument otwarty z listy: strzałka „Wstecz” wraca tu, w to samo miejsce
                                  if (/^\/(ksef|invoices\/sales)\//.test(href)) {
                                    rememberListScroll(DOCS_SCROLL_KEY)
                                    router.push(withBack(href))
                                  } else router.push(href)
                                }}
                              >
                                <FileText className="h-3 w-3" />
                                {doc.record.invoiceLink.label}
                              </Badge>
                            )}
                            {doc.record.taxInfo && (
                              <Badge variant="outline" className="gap-1 border-emerald-300 font-normal text-emerald-700 dark:text-emerald-400">
                                <CheckCircle2 className="h-3 w-3" />
                                {doc.record.taxInfo}
                              </Badge>
                            )}
                            {doc.record.amount !== null && (
                              <span className="text-muted-foreground">{money(doc.record.amount, doc.record.currency ?? 'UAH')}</span>
                            )}
                            {doc.record.counterparty && <span className="text-muted-foreground">· {doc.record.counterparty}</span>}
                            {doc.record.paymentMethod && doc.record.paymentMethod in SPOT_METHOD_LABEL && (
                              <Badge variant="outline" className="font-normal">
                                zapłacono: {SPOT_METHOD_LABEL[doc.record.paymentMethod as SpotMethod]}
                              </Badge>
                            )}
                            {doc.record.refundStatus === 'to_refund' && (
                              <Badge className="bg-rose-100 font-normal text-rose-700 hover:bg-rose-100 dark:bg-rose-950 dark:text-rose-300" title={REFUND_NOTE}>
                                Brak na wyciągu – do zwrotu płacącemu
                              </Badge>
                            )}
                            {doc.record.refundStatus === 'refunded' && (
                              <span className="text-muted-foreground">· zwrócono płacącemu</span>
                            )}
                            {doc.record.projectId && (
                              <Badge variant="outline" className="gap-1 font-normal">
                                <FolderKanban className="h-3 w-3" />
                                {projectName(doc.record.projectId)}
                              </Badge>
                            )}
                            {doc.record.payment && (
                              <Badge className="gap-1 bg-green-100 font-normal text-green-700 hover:bg-green-100">
                                <Link2 className="h-3 w-3" />
                                Opłacony{doc.record.payment.booking_date ? ` ${formatDate(doc.record.payment.booking_date)}` : ''}
                              </Badge>
                            )}
                            {doc.record.policyId && (
                              <Badge variant="outline" className="gap-1 font-normal">
                                <ShieldCheck className="h-3 w-3" />
                                W „Moje polisy”
                              </Badge>
                            )}
                          </span>
                        )}
                      </div>
                    </TableCell>
                    <TableCell className="min-w-[80px] whitespace-normal">{getCategoryLabel(doc.category)}</TableCell>
                    <TableCell onClick={e => e.stopPropagation()}>
                      {(() => {
                        const f = folderOf(doc)
                        const canFile = !!doc.record && docFolders.ready && !viewOwnOnly
                        const contract = doc.contractId ? docFolders.contracts.find(c => c.id === doc.contractId) : null
                        if (!f)
                          return canFile ? (
                            <button
                              type="button"
                              onClick={() => setFolderDoc(doc)}
                              className="whitespace-nowrap rounded-full border border-amber-400 px-2 py-0.5 text-xs text-amber-800 hover:bg-amber-50 dark:text-amber-300 dark:hover:bg-amber-950/40"
                            >
                              Bez teczki – przypisz
                            </button>
                          ) : (
                            <span className="text-muted-foreground">—</span>
                          )
                        return (
                          <button
                            type="button"
                            disabled={!canFile}
                            onClick={() => setFolderDoc(doc)}
                            title={f.auto ? 'Teczka nadana automatycznie – kliknij, żeby zmienić' : 'Kliknij, żeby zmienić teczkę'}
                            className="inline-flex max-w-[9rem] flex-col items-start rounded-md bg-emerald-50 px-2 py-0.5 text-left text-xs text-emerald-800 enabled:hover:bg-emerald-100 dark:bg-emerald-950/40 dark:text-emerald-300"
                          >
                            <span className="font-medium">{folderLabel(f.key, docFolders.folders)}</span>
                            {contract && <span className="truncate text-[11px] opacity-80">→ {contract.title}</span>}
                          </button>
                        )
                      })()}
                    </TableCell>
                    <TableCell className="whitespace-nowrap">
                      {doc.period ? (
                        <span title={`${formatDate(doc.period.from)} – ${formatDate(doc.period.to)}`}>
                          {doc.period.from.slice(0, 7) === doc.period.to.slice(0, 7)
                            ? new Date(doc.period.to).toLocaleDateString('pl-PL', { month: 'long', year: 'numeric', timeZone: 'UTC' })
                            : (
                              <>
                                {formatDate(doc.period.from)} –<br />
                                {formatDate(doc.period.to)}
                              </>
                            )}
                        </span>
                      ) : doc.doc_date ? (
                        formatDate(doc.doc_date)
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-muted-foreground">{formatDate(doc.created_at)}</TableCell>
                    <TableCell>{getStatusBadge(doc.status)}</TableCell>
                    <TableCell className="text-right" onClick={(e) => e.stopPropagation()}>
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button variant="ghost" size="icon" className="h-8 w-8" aria-label="Akcje">
                            <MoreHorizontal className="h-4 w-4" />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          <DropdownMenuItem onClick={() => openPreview(doc)}>
                            {doc.bank ? <Landmark className="h-4 w-4 mr-2" /> : <Eye className="h-4 w-4 mr-2" />}
                            {doc.bank ? 'Otwórz operacje' : 'Podgląd'}
                          </DropdownMenuItem>
                          {doc.record && doc.category !== 'note' && doc.category !== 'cash_report' && activeCompany && (
                            <DropdownMenuItem onClick={() => setNextDoc(doc.record!.id)}>
                              <Sparkles className="h-4 w-4 mr-2 text-fuchsia-600" />
                              {NA.menuItem}
                            </DropdownMenuItem>
                          )}
                          {doc.record && docFolders.ready && !viewOwnOnly && (
                            <DropdownMenuItem onClick={() => setFolderDoc(doc)}>
                              <FolderOpen className="h-4 w-4 mr-2" />
                              Teczka i umowa
                            </DropdownMenuItem>
                          )}
                          {doc.record && (
                            <DropdownMenuItem onClick={() => setLinksDoc(doc.record!)}>
                              <Link2 className="h-4 w-4 mr-2" />
                              Projekt i płatność
                            </DropdownMenuItem>
                          )}
                          {doc.record && doc.category !== 'note' && doc.category !== 'cash_report' && (
                            <DropdownMenuItem
                              onClick={() => {
                                setRetypeValue(RETYPE_KINDS.some(k => k.value === doc.category) ? doc.category : 'other')
                                setRetypeDoc(doc)
                              }}
                            >
                              <FileText className="h-4 w-4 mr-2" />
                              Zmień rodzaj
                            </DropdownMenuItem>
                          )}
                          {doc.record && doc.file_url && doc.category !== 'note' && doc.category !== 'cash_report' && (
                            <DropdownMenuItem disabled={reanalyzing === doc.record.id} onClick={() => reanalyzeRecord(doc.record!.id)}>
                              <Sparkles className="h-4 w-4 mr-2" />
                              {REANALYZE_TEXTS.label}
                            </DropdownMenuItem>
                          )}
                          {canInvoice && canMakeInvoiceFrom(doc) && (
                            <DropdownMenuItem disabled={invoicing === doc.record!.id} onClick={() => invoiceFromDoc(doc)}>
                              <Receipt className="h-4 w-4 mr-2" />
                              Wystaw fakturę na podstawie
                            </DropdownMenuItem>
                          )}
                          {canSiteProtocols && canMakeInvoiceFrom(doc) && (
                            <DropdownMenuItem onClick={() => setMoveDoc({ id: doc.record!.id, name: doc.file_name })}>
                              <ClipboardCheck className="h-4 w-4 mr-2" />
                              Przenieś do Protokołów
                            </DropdownMenuItem>
                          )}
                          {doc.record?.refundStatus === 'to_refund' && (
                            <DropdownMenuItem onClick={() => patchRecord(doc.record!.id, { refund_status: 'refunded' }, 'Oznaczono: zwrócono płacącemu')}>
                              <CheckCircle2 className="h-4 w-4 mr-2" />
                              Zwrócono płacącemu
                            </DropdownMenuItem>
                          )}
                          {doc.record?.verification === 'to_verify' && /NIP nabywcy \d{8,10}/.test(doc.record.verificationNote ?? '') && (
                            <DropdownMenuItem onClick={() => moveToOwnCompany(doc.record!.id)}>
                              <Building2 className="h-4 w-4 mr-2" />
                              Перенести до фірми з кодом покупця
                            </DropdownMenuItem>
                          )}
                          {doc.record?.verification === 'to_verify' && (
                            <DropdownMenuItem onClick={() => patchRecord(doc.record!.id, { verification_status: 'ok' }, 'Potwierdzono, że dokument dotyczy firmy')}>
                              <CheckCircle2 className="h-4 w-4 mr-2" />
                              Dotyczy firmy — potwierdź
                            </DropdownMenuItem>
                          )}
                          {doc.record &&
                            (['zus', 'us'] as const).map(a => (
                              <DropdownMenuItem key={a} onClick={() => patchRecord(doc.record!.id, { tax_authority: a }, 'Przeniesiono do «Податки та ЄСВ»')}>
                                <Calculator className="h-4 w-4 mr-2" />
                                {a === 'zus' ? 'Przenieś do Podatki: ZUS' : 'Przenieś do Podatki: urząd'}
                              </DropdownMenuItem>
                            ))}
                          {doc.record && canFinance && /\.pdf$/i.test(doc.record.name || doc.file_name || '') && (
                            <DropdownMenuItem onClick={() => readTaxInfo(doc.record!.id)}>
                              <Calculator className="h-4 w-4 mr-2" />
                              Informacja podatkowa: odczytaj kwoty do zapłaty
                            </DropdownMenuItem>
                          )}
                          {doc.record?.policyId && (
                            <DropdownMenuItem onClick={() => router.push('/client/insurance')}>
                              <ShieldCheck className="h-4 w-4 mr-2" />
                              Otwórz w „Moje polisy”
                            </DropdownMenuItem>
                          )}
                          {doc.record && doc.file_url && (doc.file_type === 'pdf' || /\.pdf$/i.test(doc.file_name || '')) && (
                            <DropdownMenuItem onClick={() => setStampSource({ kind: 'document', id: doc.record!.id, name: doc.file_name })}>
                              <Stamp className="h-4 w-4 mr-2" />
                              {ST.menuItem}
                            </DropdownMenuItem>
                          )}
                          {doc.record && doc.file_url && canHr && doc.category !== 'note' && doc.category !== 'cash_report' && (
                            <DropdownMenuItem onClick={() => setToWorker({ id: doc.record!.id, name: doc.file_name })}>
                              <UserPlus className="h-4 w-4 mr-2" />
                              {TW.menuItem}
                            </DropdownMenuItem>
                          )}
                          {doc.file_url && (
                            <DropdownMenuItem onClick={() => window.open(doc.file_url, '_blank')}>
                              <ExternalLink className="h-4 w-4 mr-2" />
                              Otwórz w nowej karcie
                            </DropdownMenuItem>
                          )}
                          {doc.file_url && (
                            <DropdownMenuItem 
                              onClick={() => {
                                const a = document.createElement('a')
                                a.href = doc.file_url
                                a.download = doc.file_name
                                document.body.appendChild(a)
                                a.click()
                                document.body.removeChild(a)
                              }}
                            >
                              <Download className="h-4 w-4 mr-2" />
                              Pobierz
                            </DropdownMenuItem>
                          )}
                          {!doc.record && doc.source === 'whatsapp' && (
                            <DropdownMenuItem className="text-red-600 focus:text-red-600" onClick={() => deleteWhatsAppFile(doc.id, doc.file_name)}>
                              <Trash2 className="h-4 w-4 mr-2" />
                              Видалити
                            </DropdownMenuItem>
                          )}
                          {doc.record && (
                            <DropdownMenuItem className="text-red-600 focus:text-red-600" onClick={() => deleteRecord(doc.record!.id, doc.file_name)}>
                              <Trash2 className="h-4 w-4 mr-2" />
                              Usuń
                            </DropdownMenuItem>
                          )}
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            </StickyXScroll>
          )}
        </CardContent>
      </Card>

      {/* Modal podglądu dokumentu */}
      <Dialog open={!!previewDoc} onOpenChange={(open) => !open && closePreview()}>
        <DialogContent className="max-w-4xl max-h-[90vh] overflow-y-auto overflow-x-hidden overscroll-contain flex flex-col">
          <DialogHeader className="flex-shrink-0 min-w-0">
            <DialogTitle className="flex items-start gap-2 min-w-0 break-words [overflow-wrap:anywhere] pr-6">
              {previewDoc?.source === 'whatsapp' && (
                <MessageSquare className="h-5 w-5 shrink-0 text-green-600" />
              )}
              <span className="min-w-0">{previewDoc?.file_name || 'Podgląd dokumentu'}</span>
            </DialogTitle>
          </DialogHeader>
          
          {previewDoc && (
            <div className="flex min-w-0 flex-col gap-4">
              {/* Akcje: co zrobić z dokumentem */}
              {previewDoc.record && (
                <div className="flex flex-col gap-2 flex-shrink-0">
                  {previewDoc.record.verification === 'to_verify' && (
                    <div className="flex flex-col gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800 dark:border-red-900 dark:bg-red-950/30 dark:text-red-300">
                      <span className="flex items-start gap-1">
                        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                        <span>Do weryfikacji: {previewDoc.record.verificationNote || 'nie widać, czy dotyczy firmy'}</span>
                      </span>
                      <Button size="sm" className="w-fit bg-emerald-600 text-white hover:bg-emerald-700" disabled={!!docAction} onClick={() => void confirmRecord(previewDoc.record!.id)}>
                        <CheckCircle2 className="h-4 w-4 mr-1" />
                        Zatwierdź – wszystko OK
                      </Button>
                    </div>
                  )}
                  <div className="flex flex-wrap gap-2">
                    {previewDoc.record.invoiceLink?.href && previewDoc.category !== 'sales_invoice' && (
                      <Button size="sm" variant="outline" onClick={() => router.push(previewDoc.record!.invoiceLink!.href!)} title="Status płatności (do zapłaty / zapłacona) ustawiasz na liście Faktury → Zakupy">
                        <Receipt className="h-4 w-4 mr-1" />
                        Otwórz w Zakupach (płatność)
                      </Button>
                    )}
                    {!previewDoc.record.invoiceLink &&
                      ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'].includes(previewDoc.media_content_type ?? '') &&
                      previewDoc.category !== 'sales_invoice' && (
                        <Button size="sm" disabled={!!docAction} onClick={() => previewToCost(previewDoc)}>
                          {docAction === 'to_cost' ? <Loader2 className="h-4 w-4 mr-1 animate-spin" /> : <Receipt className="h-4 w-4 mr-1" />}
                          Dodaj do kosztów
                        </Button>
                      )}
                    <Button size="sm" variant="outline" disabled={!!docAction} onClick={() => openForward(previewDoc)}>
                      <Forward className="h-4 w-4 mr-1" />
                      Przekaż do…
                    </Button>
                    <Button size="sm" variant="outline" disabled={!!docAction} onClick={() => previewReject(previewDoc)}>
                      {previewDoc.status === 'rejected' ? <Undo2 className="h-4 w-4 mr-1" /> : <Ban className="h-4 w-4 mr-1" />}
                      {previewDoc.status === 'rejected' ? 'Przywróć' : 'Odrzuć'}
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      className="text-red-600 hover:text-red-700"
                      disabled={!!docAction}
                      onClick={async () => {
                        const r = previewDoc.record!
                        if (await deleteRecord(r.id, previewDoc.file_name)) closePreview()
                      }}
                    >
                      <Trash2 className="h-4 w-4 mr-1" />
                      Usuń
                    </Button>
                  </div>
                  {forwardOpen && (
                    <div className="flex flex-col gap-2 rounded-lg border p-3 sm:flex-row sm:items-center">
                      <select
                        className="h-9 rounded-md border bg-background px-2 text-sm"
                        value={forwardTo}
                        onChange={e => setForwardTo(e.target.value)}
                      >
                        <option value="">{forwardPeople === null ? 'Wczytuję osoby…' : forwardPeople.length ? 'Wybierz osobę…' : 'Brak innych osób w firmie'}</option>
                        {(forwardPeople ?? []).map(p => (
                          <option key={p.id} value={p.id}>
                            {p.name} ({p.role})
                          </option>
                        ))}
                      </select>
                      <Input
                        className="h-9 flex-1"
                        placeholder="Dopisek (opcjonalnie), np. sprawdź i dodaj do kosztów"
                        value={forwardNote}
                        maxLength={1000}
                        onChange={e => setForwardNote(e.target.value)}
                      />
                      <Button size="sm" disabled={!forwardTo || docAction === 'forward'} onClick={() => sendForward(previewDoc)}>
                        {docAction === 'forward' ? <Loader2 className="h-4 w-4 mr-1 animate-spin" /> : null}
                        Przekaż
                      </Button>
                    </div>
                  )}
                </div>
              )}
              {/* Księgowa prosi o wyjaśnienie: pytanie i odpowiedź klienta */}
              {previewDoc.record && previewDoc.status === 'to_clarify' && (
                <ClarifyAnswer
                  documentId={previewDoc.record.id}
                  note={previewDoc.statusNote ?? null}
                  onAnswered={() => {
                    setPreviewDoc(d => (d ? { ...d, status: 'to_verify' } : d))
                    loadRecords()
                  }}
                />
              )}
              {/* Informacje o dokumencie */}
              <div className="grid grid-cols-2 md:grid-cols-4 gap-4 p-4 bg-muted/50 rounded-lg flex-shrink-0 [&>*]:min-w-0 [overflow-wrap:anywhere]">
                <div>
                  <p className="text-xs text-muted-foreground">Kategoria</p>
                  <p className="font-medium">{getCategoryLabel(previewDoc.category)}</p>
                </div>
                <div>
                  <p className="text-xs text-muted-foreground">Status</p>
                  <div className="mt-1">{getStatusBadge(previewDoc.status)}</div>
                </div>
                <div>
                  <p className="text-xs text-muted-foreground">Data dodania</p>
                  <p className="font-medium flex items-center gap-1">
                    <Clock className="h-3 w-3" />
                    {formatDate(previewDoc.created_at)}
                  </p>
                </div>
                {previewDoc.record?.amount !== null && previewDoc.record?.amount !== undefined && (
                  <div>
                    <p className="text-xs text-muted-foreground">Kwota</p>
                    <p className="font-medium">{money(previewDoc.record.amount, previewDoc.record.currency ?? 'UAH')}</p>
                  </div>
                )}
                {previewDoc.record?.docDate && (
                  <div>
                    <p className="text-xs text-muted-foreground">Data dokumentu</p>
                    <p className="font-medium">{formatDate(previewDoc.record.docDate)}</p>
                  </div>
                )}
                {previewDoc.record?.counterparty && (
                  <div>
                    <p className="text-xs text-muted-foreground">Kontrahent</p>
                    <p className="font-medium truncate">{previewDoc.record.counterparty}</p>
                  </div>
                )}
                {previewDoc.record && (
                  <div>
                    <p className="text-xs text-muted-foreground">Projekt</p>
                    <p className="font-medium truncate">{projectName(previewDoc.record.projectId) ?? '—'}</p>
                  </div>
                )}
                {previewDoc.record && (
                  <div>
                    <p className="text-xs text-muted-foreground">Płatność</p>
                    <p className="font-medium">
                      {previewDoc.record.payment
                        ? `Z wyciągu${previewDoc.record.payment.booking_date ? ` (${formatDate(previewDoc.record.payment.booking_date)})` : ''}`
                        : previewDoc.record.paymentMethod && previewDoc.record.paymentMethod in SPOT_METHOD_LABEL
                          ? `Zapłacono: ${SPOT_METHOD_LABEL[previewDoc.record.paymentMethod as SpotMethod]}`
                          : 'Brak'}
                    </p>
                  </div>
                )}
                {previewDoc.record && (
                  <div className="flex items-end">
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        const r = previewDoc.record!
                        closePreview()
                        setLinksDoc(r)
                      }}
                    >
                      <Link2 className="h-4 w-4 mr-1" />
                      Projekt i płatność
                    </Button>
                  </div>
                )}
                {previewDoc.sender_phone && (
                  <div>
                    <p className="text-xs text-muted-foreground">Nadawca</p>
                    <p className="font-medium flex items-center gap-1 min-w-0">
                      <Phone className="h-3 w-3 shrink-0" />
                      <span className="min-w-0 break-all">{previewDoc.sender_phone.replace(/^whatsapp:/i, '')}</span>
                    </p>
                  </div>
                )}
              </div>

              {/* Treść wiadomości (jeśli istnieje) */}
              {previewDoc.message_body && (
                <div className="p-4 bg-green-50 border border-green-200 rounded-lg flex-shrink-0">
                  <p className="text-xs text-green-700 mb-1 font-medium">
                    {previewDoc.source === 'whatsapp' ? 'Treść wiadomości WhatsApp:' : previewDoc.category === 'note' ? 'Treść notatki:' : 'Opis:'}
                  </p>
                  <p className="text-sm text-green-900 whitespace-pre-wrap">{previewDoc.message_body}</p>
                </div>
              )}

              {/* Kontrolki obrazu */}
              {previewDoc.file_url && (
                <div className="flex items-center justify-center gap-2 flex-shrink-0">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setImageZoom(Math.max(25, imageZoom - 25))}
                    disabled={imageZoom <= 25}
                  >
                    <ZoomOut className="h-4 w-4" />
                  </Button>
                  <span className="text-sm text-muted-foreground min-w-[60px] text-center">
                    {imageZoom}%
                  </span>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setImageZoom(Math.min(200, imageZoom + 25))}
                    disabled={imageZoom >= 200}
                  >
                    <ZoomIn className="h-4 w-4" />
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setImageRotation((imageRotation + 90) % 360)}
                  >
                    <RotateCw className="h-4 w-4" />
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => window.open(previewDoc.file_url, '_blank')}
                  >
                    <ExternalLink className="h-4 w-4 mr-1" />
                    Otwórz
                  </Button>
                  {previewDoc.file_url.startsWith(FILES_ROUTE_PREFIX) && previewDoc.file_type !== 'pdf' && previewDoc.media_content_type !== 'application/pdf' && (
                    <Button variant="outline" size="sm" asChild>
                      <a href={originalFileUrl(previewDoc.file_url)}>
                        <Download className="h-4 w-4 mr-1" />
                        Pobierz oryginał
                      </a>
                    </Button>
                  )}
                </div>
              )}

              {/* Podgląd pliku (obraz lub PDF) */}
              {previewDoc.file_url ? (
                <div className="overflow-auto bg-muted/30 rounded-lg p-2 sm:p-4 min-h-[300px] flex">
                  {previewDoc.file_type === 'pdf' || previewDoc.media_content_type === 'application/pdf' ? (
                    // PDF Preview
                    <div className="text-center m-auto">
                      <FileText className="h-20 w-20 mx-auto text-red-500 mb-4" />
                      <p className="text-lg font-medium mb-2">Dokument PDF</p>
                      <p className="text-sm text-muted-foreground mb-4">{previewDoc.file_name}</p>
                      <Button
                        variant="default"
                        onClick={() => window.open(previewDoc.file_url, '_blank')}
                      >
                        <ExternalLink className="h-4 w-4 mr-2" />
                        Otwórz PDF
                      </Button>
                    </div>
                  ) : !imageError ? (
                    // Image Preview
                    // Powiększenie zmienia szerokość obrazu (nie transform), więc cały obraz da się przewinąć w dół i na boki
                    <img
                      src={previewDoc.file_url}
                      alt={previewDoc.file_name}
                      className="m-auto h-auto max-w-none shrink-0 object-contain transition-[width] duration-200"
                      style={{
                        width: `${imageZoom}%`,
                        transform: imageRotation ? `rotate(${imageRotation}deg)` : undefined,
                      }}
                      onError={() => setImageError(true)}
                    />
                  ) : (
                    // Error fallback with retry button
                    <div className="text-center m-auto">
                      <FileText className="h-16 w-16 mx-auto text-muted-foreground mb-4" />
                      <p className="text-muted-foreground mb-2">Nie można załadować podglądu</p>
                      <p className="text-sm text-muted-foreground mb-4 max-w-md">
                        Plik może być niedostępny albo uszkodzony. Spróbuj pobrać go ponownie.
                      </p>
                      <Button variant="default" onClick={() => setImageError(false)}>
                        <Download className="h-4 w-4 mr-2" />
                        Spróbuj ponownie
                      </Button>
                    </div>
                  )}
                </div>
              ) : (
                <div className="flex-1 flex items-center justify-center bg-muted/30 rounded-lg min-h-[300px]">
                  <div className="text-center">
                    <FileText className="h-16 w-16 mx-auto text-muted-foreground mb-4" />
                    <p className="text-muted-foreground">Brak załącznika</p>
                  </div>
                </div>
              )}

              {/* Dane wyekstrahowane (jeśli istnieją) */}
              {previewDoc.extracted_data && Object.keys(previewDoc.extracted_data).length > 0 && (
                <div className="p-4 bg-blue-50 border border-blue-200 rounded-lg flex-shrink-0">
                  <p className="text-xs text-blue-700 mb-2 font-medium">Wyekstrahowane dane:</p>
                  <div className="grid grid-cols-2 gap-2 text-sm">
                    {Object.entries(previewDoc.extracted_data).map(([key, value]) => (
                      <div key={key}>
                        <span className="text-blue-600">{key}:</span>{' '}
                        <span className="text-blue-900">{String(value)}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
              {commentable(previewDoc) && <RecordComments type="document" id={previewDoc.id} compact onChange={reloadDocComments} />}
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Upload Modal */}
      <Dialog open={!!retypeDoc} onOpenChange={open => !open && setRetypeDoc(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Zmień rodzaj dokumentu</DialogTitle>
          </DialogHeader>
          <div className="space-y-3">
            <p className="text-sm text-muted-foreground">{retypeDoc?.file_name}</p>
            <select
              aria-label="Rodzaj dokumentu"
              value={retypeValue}
              onChange={e => setRetypeValue(e.target.value)}
              className="h-9 w-full rounded-md border bg-background px-2 text-sm"
            >
              {RETYPE_KINDS.map(k => (
                <option key={k.value} value={k.value}>{k.label}</option>
              ))}
            </select>
            <p className="text-xs text-muted-foreground">
              Faktura kosztowa i paragon trafią do opisu w Faktury → Zakupy, faktura sprzedaży – jako szkic do Faktury → Sprzedaż.
            </p>
            <div className="flex gap-2">
              <Button
                className="flex-1"
                onClick={async () => {
                  const d = retypeDoc
                  if (!d?.record) return
                  setRetypeDoc(null)
                  await patchRecord(d.record.id, { document_type: retypeValue }, `Zmieniono rodzaj: ${getCategoryLabel(retypeValue)}`)
                }}
              >
                Zapisz
              </Button>
              <Button variant="outline" className="flex-1" onClick={() => setRetypeDoc(null)}>
                Anuluj
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={showUploadModal} onOpenChange={open => (open ? setShowUploadModal(true) : !uploading && resetUpload())}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>Dodaj dokument</DialogTitle>
          </DialogHeader>

          <div className="space-y-4">
            {manualKind ? (
              <div className="space-y-1.5">
                <label className="text-sm font-medium" htmlFor="docKind">Rodzaj dokumentu</label>
                <select
                  id="docKind"
                  value={docKind}
                  onChange={e => setDocKind(e.target.value)}
                  className="h-9 w-full rounded-md border bg-background px-2 text-sm"
                >
                  {docKinds.map(k => (
                    <option key={k.value} value={k.value}>{k.label}</option>
                  ))}
                </select>
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">
                Wrzuć dowolny dokument – AI rozpozna, co to jest (faktura kosztowa lub sprzedaży, paragon, polisa, umowa, inny) i odczyta dane.{' '}
                <button type="button" className="text-primary underline underline-offset-2" onClick={() => setManualKind(true)}>
                  Wybierz rodzaj ręcznie
                </button>
              </p>
            )}

            {/* File Input */}
            <div className={`border-2 border-dashed rounded-lg p-6 text-center cursor-pointer transition ${uploadDrop.dragging ? 'border-primary bg-primary/5' : 'border-muted-foreground/25 hover:border-muted-foreground/50'}`}
              onClick={() => document.getElementById('fileInput')?.click()}
              {...uploadDrop.bind}
            >
              <Upload className="h-8 w-8 mx-auto mb-2 text-muted-foreground" />
              <p className="font-medium">{uploadDrop.dragging ? 'Upuść plik tutaj' : isNote ? 'Załącz plik (opcjonalnie)' : 'Kliknij albo przeciągnij tutaj pliki'}</p>
              <p className="text-sm text-muted-foreground">
                {isNote ? 'Notatkę możesz zapisać bez pliku' : 'PDF, zdjęcie, Word, Excel albo CSV (do 50 MB). ZIP z fakturami z innego programu otworzymy w imporcie historii.'}
              </p>
              <input
                id="fileInput"
                type="file"
                multiple={!isNote}
                hidden
                onChange={(e) => handleFileSelect(e.target.files)}
                accept="image/*,.pdf,.doc,.docx,.xls,.xlsx,.csv,.txt,.sta,.mt940,.940,.xml,.exp,.zip"
              />
            </div>

            {/* Selected Files */}
            {uploadedFiles.length > 0 && (
              <div className="space-y-1">
                {uploadedFiles.map((file) => (
                  <div key={file.name} className="text-sm text-muted-foreground flex items-center gap-2">
                    <FileText className="h-4 w-4 shrink-0" />
                    <span className="truncate">{file.name}</span>
                  </div>
                ))}
              </div>
            )}

            {isStatement ? (
              <p className="rounded-md border p-3 text-sm text-muted-foreground">
                MT940, camt.053 (XML), CSV albo PDF z banku. Operacje trafią do Wyciągów bankowych i zostaną dopasowane do faktur. PDF pokażemy najpierw do sprawdzenia, a operacji, które już są, nie zapiszemy drugi raz.
              </p>
            ) : (
              <div className="space-y-3">
                <div className="grid gap-3 sm:grid-cols-2">
                  {multiFile && (
                    <p className="rounded-md bg-muted/50 p-2 text-xs text-muted-foreground sm:col-span-2">
                      Wybrano {uploadedFiles.length} pliki: nazwę, kwotę, datę i kontrahenta odczytamy osobno z każdego pliku.
                    </p>
                  )}
                  {!multiFile && (
                  <div className="space-y-1 sm:col-span-2">
                    <label className="text-xs text-muted-foreground">{isNote ? 'Tytuł notatki' : 'Nazwa (opcjonalnie, domyślnie nazwa pliku)'}</label>
                    <Input value={meta.name} maxLength={200} onChange={e => setMetaField('name', e.target.value)} />
                  </div>
                  )}
                  {isCash && (
                    <p className="rounded-md bg-muted/50 p-2 text-xs text-muted-foreground sm:col-span-2">
                      Zdjęcie albo PDF raportu miesięcznego z kasy, raportów dobowych (może być kilka na jednym zdjęciu albo kilka plików) lub zestawienia paragonów z programu kasowego.
                      Odczytamy okres, liczbę paragonów i sprzedaż netto, VAT i brutto w każdej stawce. Wynik trafi do sprzedaży za ten miesiąc i zobaczy go księgowa.
                    </p>
                  )}
                  {!isNote && !isCash && !multiFile && (
                    <>
                      <div className="space-y-1">
                        <label className="text-xs text-muted-foreground">Kwota brutto</label>
                        <Input inputMode="decimal" placeholder="np. 123,45" value={meta.amount} onChange={e => setMetaField('amount', e.target.value)} />
                      </div>
                      <div className="space-y-1">
                        <label className="text-xs text-muted-foreground">Data dokumentu</label>
                        <Input type="date" value={meta.docDate} onChange={e => setMetaField('docDate', e.target.value)} />
                      </div>
                      <div className="space-y-1 sm:col-span-2">
                        <label className="text-xs text-muted-foreground">{docKind === 'policy' ? 'Ubezpieczyciel / kontrahent' : 'Kontrahent'}</label>
                        <Input value={meta.counterparty} maxLength={300} onChange={e => setMetaField('counterparty', e.target.value)} />
                      </div>
                    </>
                  )}
                  <ModuleOnly module="projects">
                    <div className="space-y-1 sm:col-span-2">
                      <label className="text-xs text-muted-foreground">Projekt</label>
                      <ProjectSelect
                        projects={projects}
                        value={meta.projectId}
                        onChange={id => setMetaField('projectId', id)}
                        onCreate={async name => {
                          const p = await createProject(name)
                          setMetaField('projectId', p.id)
                        }}
                      />
                    </div>
                  </ModuleOnly>
                  <div className="space-y-1 sm:col-span-2">
                    <label className="text-xs text-muted-foreground">{isNote ? 'Treść notatki' : 'Opis (opcjonalnie)'}</label>
                    <Textarea rows={isNote ? 5 : 2} maxLength={5000} value={meta.description} onChange={e => setMetaField('description', e.target.value)} />
                  </div>
                </div>

                {docKind === 'policy' && (
                  <div className="space-y-3 rounded-md border p-3">
                    {canFleet ? (
                      <>
                        <label className="flex items-center gap-2 text-sm font-medium">
                          <input type="checkbox" className="h-4 w-4" checked={meta.addToPolicies} onChange={e => setMetaField('addToPolicies', e.target.checked)} />
                          Dodaj też do „Moje polisy”
                        </label>
                        {meta.addToPolicies && multiFile && (
                          <p className="text-xs text-muted-foreground">
                            Numer, ubezpieczyciela, okres i składkę odczytamy z każdego pliku. Kontynuację (ten sam numer) i aneks dopiszemy do istniejącej polisy zamiast tworzyć nową.
                          </p>
                        )}
                        {meta.addToPolicies && !multiFile && (
                          <div className="grid gap-3 sm:grid-cols-2">
                            <Input placeholder="Numer polisy (z pliku)" value={meta.policyNumber} maxLength={100} onChange={e => setMetaField('policyNumber', e.target.value)} />
                            <Input placeholder="Ubezpieczyciel (z pliku)" value={meta.insurerName} maxLength={200} onChange={e => setMetaField('insurerName', e.target.value)} />
                            <div className="space-y-1">
                              <label className="text-xs text-muted-foreground">Ochrona od</label>
                              <Input type="date" value={meta.policyStart} onChange={e => setMetaField('policyStart', e.target.value)} />
                            </div>
                            <div className="space-y-1">
                              <label className="text-xs text-muted-foreground">Ochrona do</label>
                              <Input type="date" value={meta.policyEnd} onChange={e => setMetaField('policyEnd', e.target.value)} />
                            </div>
                            <p className="text-xs text-muted-foreground sm:col-span-2">
                              Puste pola odczytamy z pliku (numer, ubezpieczyciel, okres, składka, rodzaj). Kontynuację z tym samym numerem i aneks dopiszemy do istniejącej polisy zamiast tworzyć nową.
                            </p>
                          </div>
                        )}
                      </>
                    ) : (
                      <p className="text-sm text-muted-foreground">Polisa zapisze się w dokumentach. Do „Moje polisy” może ją dodać osoba z dostępem do polis, pojazdów i leasingów.</p>
                    )}
                  </div>
                )}

                <p className="text-xs text-muted-foreground">
                  Płatność z wyciągu podepniesz po zapisaniu: menu ⋯ przy dokumencie, „Projekt i płatność”.
                </p>
              </div>
            )}

            {/* Actions */}
            <div className="flex gap-2">
              <Button 
                className="flex-1"
                onClick={handleUpload}
                disabled={!canSubmit || uploading}
              >
                {uploading ? (
                  <>
                    <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                    Wysyłanie...
                  </>
                ) : isNote ? (
                  'Zapisz notatkę'
                ) : (
                  'Wyślij dokumenty'
                )}
              </Button>
              <Button 
                variant="outline"
                className="flex-1"
                onClick={resetUpload}
                disabled={uploading}
              >
                Anuluj
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      <MoveToProtocolsDialog
        doc={moveDoc}
        companyId={activeCompany?.id}
        onClose={() => setMoveDoc(null)}
        onDone={r => {
          setMoveDoc(null)
          toast.success(
            r.existing
              ? `Ten dokument już jest w Protokołach (${r.number})`
              : r.invoiceNumber
                ? `Protokół ${r.number} przeniesiony i podpięty do wystawionej faktury ${r.invoiceNumber}`
              : r.needsWriter
                ? `Protokół ${r.number} wysłany protokolantowi do uzupełnienia prac`
                : `Protokół ${r.number} czeka na zatwierdzenie w Protokołach`,
            { action: { label: 'Otwórz', onClick: () => router.push(`/invoices/protokoly-robot/${r.protocolId}`) }, duration: 10000 },
          )
          void loadRecords()
        }}
      />

      {linksDoc && (
        <DocumentLinksDialog
          key={linksDoc.id}
          doc={linksDoc}
          projects={projects}
          canFinance={canFinance}
          onCreateProject={createProject}
          onClose={() => setLinksDoc(null)}
          onChanged={loadRecords}
        />
      )}

      {previews[0] && activeCompany && (
        <PdfPreviewDialog
          key={previews[0].file_name + previews.length}
          preview={previews[0]}
          companyId={activeCompany.id}
          accountId={statementAccount ?? ''}
          onClose={() => setPreviews(p => p.slice(1))}
          onSaved={() => {
            setPreviews(p => p.slice(1))
            loadStatements()
          }}
        />
      )}
      {stampSource && activeCompany && (
        <StampPdfDialog companyId={activeCompany.id} source={stampSource} onClose={() => setStampSource(null)} onDone={() => loadRecords()} />
      )}
      {activeCompany && (
        <AddToWorkerDialog
          companyId={activeCompany.id}
          source={toWorker}
          onClose={() => setToWorker(null)}
          onRemove={async id => {
            // pismo poufne: po dodaniu do kartoteki zostaje tylko tam
            const res = await fetch(`/api/documents/${id}`, { method: 'DELETE' })
            const j = await res.json().catch(() => ({}))
            if (!res.ok || !j.success) toast.error(j.error || TW.removeFailed)
            else toast.success(TW.removed)
            await loadRecords()
          }}
        />
      )}
      {folderDoc && activeCompany && (
        <DocumentFolderDialog
          companyId={activeCompany.id}
          doc={{
            id: folderDoc.id,
            name: folderDoc.file_name,
            folderKey: folderDoc.folderKey ?? null,
            autoFolder: folderOf(folderDoc)?.key ?? null,
            contractId: folderDoc.contractId ?? null,
          }}
          folders={docFolders.folders}
          contracts={docFolders.contracts}
          onClose={() => setFolderDoc(null)}
          onSaved={loadRecords}
          onFolderCreated={f => docFolders.setFolders(list => [...list, f].sort((a, b) => a.name.localeCompare(b.name, 'pl')))}
        />
      )}
      {activeCompany && (
        <DocumentNextActions
          companyId={activeCompany.id}
          docIds={nextDoc ? [nextDoc] : []}
          onClose={() => {
            setNextDoc(null)
            void loadRecords()
          }}
        />
      )}
      {manageFolders && activeCompany && (
        <ManageFoldersDialog
          companyId={activeCompany.id}
          folders={docFolders.folders}
          onClose={() => setManageFolders(false)}
          onChanged={async () => {
            await docFolders.reload()
            await loadRecords()
          }}
        />
      )}
    </div>
  )
}

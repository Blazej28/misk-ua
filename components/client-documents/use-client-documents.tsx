'use client'

import { CM_T } from '@/lib/documents/company-move-texts'
import { expandTnefFiles } from '@/lib/files/tnef'
import { rememberListScroll, useRestoreListScroll, withBack } from '@/lib/list-scroll'
import { useCommentCounts } from '@/components/comments/comment-count'
import { useState, useEffect, useRef } from 'react'
import { useApp } from '@/lib/context'
import { Badge } from '@/components/ui/badge'
import { FileText, MessageSquare, Landmark, StickyNote, ShieldCheck, BadgeCheck, Mail } from 'lucide-react'
import { type StampSource } from '@/components/stamps/stamp-pdf-dialog'
import { type ToWorkerSource } from '@/components/documents/add-to-worker-dialog'
import type { ProjectChoice } from '@/components/invoicing/project-select'
import { money, type DocRecord } from '@/components/documents/document-links-dialog'
import { useRouter } from 'next/navigation'
import {
  announceImport,
  isPdf,
  sendStatement,
  STATEMENT_EXT,
  type PdfPreview,
} from '@/components/bank/statement-import'
import { handOverToImport, IMPORT_PATH, isZipFile } from '@/lib/import/pending-files'
import { toast } from 'sonner'
import { showPayrollImport } from '@/components/tax/payroll-toast'
import { useFileDrop } from '@/lib/files/use-file-drop'
import { FlowStatusBadge } from '@/components/documents/flow-status'
import { isFlowStatus } from '@/lib/documents/flow'
import { FLOW_STATUS_LABELS } from '@/lib/documents/flow-texts'
import { withEffectiveMime } from '@/lib/files/mime'
import { moduleOn, useCompanyAccess } from '@/lib/use-company-access'
import { isCompanyAccountantRole } from '@/lib/auth/accountant-hidden'
import { invoiceFromDocument } from '@/components/documents/protocol-actions'
import { LT } from '@/lib/licenses/texts'
import { useDocumentFolders } from '@/components/documents/document-folders'
import { effectiveFolder, FIXED_FOLDERS, customFolderKey } from '@/lib/contracts/folders'
import { appendUploadFile, tooBigMessage } from '@/lib/storage/staged-upload'
import {
  type Document,
  type DocumentRow,
  DOC_KINDS,
  rowToDocument,
  type SortKey,
  docDateOf,
  EMPTY_META,
  type BankImport,
  looksLikeStatement,
  importToDocument,
  DOCS_SCROLL_KEY,
} from '@/components/client-documents/documents-model'

/** Stan i akcje ekranu „Moje dokumenty” (lista, filtry, podgląd, przesyłanie, przeniesienia). */
export function useClientDocuments() {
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
  const cashPerm =
    !!myAccess &&
    (myAccess.permissions.includes('cash_reports') ||
      (!myAccess.ownOnly &&
        myAccess.view.invoices &&
        (myAccess.permissions.includes('invoices') || myAccess.permissions.includes('documents'))))
  const canAddCash = cashOn && cashPerm
  // Kasjer bez dostępu do Faktur dodaje i poprawia raporty tutaj
  const cashierPanel =
    cashOn && !!myAccess?.permissions.includes('cash_reports') && (!!myAccess?.ownOnly || !myAccess?.view.invoices)
  // Pracownik (widzi tylko swoje dokumenty) nie układa teczek
  const viewOwnOnly = !!myAccess?.ownOnly
  // Protokół → faktura: kto wystawia faktury; „Przenieś do Protokołów”: moduł protokolantów (nie dla księgowej)
  const canInvoice = !!myAccess?.permissions.includes('invoices')
  const canSiteProtocols =
    canInvoice && moduleOn(myAccess, 'site_protocols') && !isCompanyAccountantRole(myAccess?.role)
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
  // ⋯ → „Co z tym zrobić? (MiSKa)”: okno akcji jak przy załączniku w Poczcie
  const [nextDoc, setNextDoc] = useState<string | null>(null)
  const docFolders = useDocumentFolders(activeCompany?.id)
  const [showFilters, setShowFilters] = useState(false)
  const activeFilterCount = [
    filterStatus,
    filterCategory,
    filterSource,
    filterProject,
    filterDateFrom,
    filterDateTo,
  ].filter(Boolean).length
  const [sortBy, setSortBy] = useState<SortKey>('doc_desc')
  // Domyślnie rodzaj rozpoznaje AI; lista rodzajów jest pod „Wybierz rodzaj ręcznie”
  const [docKind, setDocKind] = useState<string>('auto')
  const [manualKind, setManualKind] = useState(false)
  // Moje dokumenty → ⋯ → „Zmień rodzaj”
  const [retypeDoc, setRetypeDoc] = useState<Document | null>(null)
  /** „Usuń wyciąg” – okno z podsumowaniem i potwierdzeniem (components/bank/delete-import-dialog.tsx) */
  const [deleteImport, setDeleteImport] = useState<string | null>(null)
  const [retypeValue, setRetypeValue] = useState('other')
  useEffect(() => {
    if (docKind === 'cash_report' && !canAddCash) setDocKind('auto')
  }, [docKind, canAddCash])
  const { counts: docComments, reload: reloadDocComments } = useCommentCounts(activeCompany?.id, 'document')
  const [meta, setMeta] = useState(EMPTY_META)
  const setMetaField = <K extends keyof typeof EMPTY_META>(k: K, v: (typeof EMPTY_META)[K]) =>
    setMeta(m => ({ ...m, [k]: v }))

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
      setLinksDoc(cur => (cur ? (list.find(d => d.id === cur.id)?.record ?? cur) : cur))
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
      const res = await fetch(`/api/documents/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })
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
  // ⋯ → „Перенести до фірми з кодом покупця”: na dokumencie jest NIP innej firmy tej osoby
  const moveToOwnCompany = async (id: string) => {
    try {
      const check = await fetch(`/api/documents/${id}/action`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'move_company', check: true }),
      })
      const c = await check.json().catch(() => ({}))
      if (!check.ok || !c.target) throw new Error(c.error || CM_T.ui.checkFailed)
      if (!window.confirm(CM_T.ui.confirm(c.target.name, c.target.nip))) return
      const res = await fetch(`/api/documents/${id}/action`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'move_company' }),
      })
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
    if (
      !window.confirm(
        `Видалити файл «${name}», надісланий через WhatsApp? Він зникне з «Мої документи» та з історії розмови WhatsApp у застосунку.`,
      )
    )
      return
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
      toast.success(
        j.removedObligations
          ? `Usunięto dokument i ${j.removedObligations} zobowiązań z niego odczytanych`
          : 'Usunięto dokument',
      )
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
        toast.error(j.error, {
          duration: 15000,
          action: { label: 'Zapisz mimo to', onClick: () => void readTaxInfo(id, true) },
        })
        return
      }
      if (!res.ok) throw new Error(j.error || 'Nie udało się odczytać dokumentu')
      if (showPayrollImport(j)) {
        await loadRecords()
        return
      }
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
  // ⋯ → „Przeanalizuj ponownie (AI)”: nowy odczyt zapisanego pliku (rodzaj, kwoty, lista płac → Kadry)
  const [reanalyzing, setReanalyzing] = useState<string | null>(null)
  const reanalyzeRecord = async (id: string): Promise<void> => {
    if (reanalyzing) return
    setReanalyzing(id)
    const t = toast.loading('AI czyta dokument jeszcze raz…')
    try {
      const res = await fetch(`/api/documents/${id}/reanalyze`, { method: 'POST' })
      const j = await res.json().catch(() => ({}))
      toast.dismiss(t)
      if (!res.ok || !j.success) throw new Error(j.error || 'Nie udało się przeanalizować dokumentu')
      if (j.read_failed) {
        toast.error('AI dalej nie odczytało tego pliku. Wybierz rodzaj ręcznie: ⋯ → „Zmień rodzaj”.', {
          duration: 10000,
        })
      } else if (!showPayrollImport(j)) {
        const kind = j.kind === 'payroll' ? 'Lista płac / rachunki' : getCategoryLabel(String(j.document_type))
        toast.success(
          `Rozpoznano: ${kind}.${j.type_changed ? ' Zmieniono rodzaj dokumentu.' : ''}${j.message ? ` ${j.message}` : ''}`,
          { duration: 9000 },
        )
      }
      if (j.warning) toast.warning(j.warning, { duration: 12000 })
      await loadRecords()
    } catch (e) {
      toast.dismiss(t)
      toast.error(e instanceof Error ? e.message : 'Nie udało się przeanalizować dokumentu')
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
      toast.success(
        r.existing
          ? 'Szkic faktury z tego dokumentu już jest – otwieram go'
          : 'Szkic faktury gotowy – sprawdź dane i kliknij „Wystaw”',
      )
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
  const projectName = (id: string | null | undefined) =>
    id ? (projects.find(p => p.id === id)?.name ?? 'Projekt') : null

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

  // Filter by search query and filters
  // Dokumenty ZUS i urzędów są w „Podatki i ZUS”
  const toVerifyCount = records.filter(d => d.record?.verification === 'to_verify' && !d.record?.taxAuthority).length
  // Dokumenty ZUS i urzędów są też w „Podatki i ZUS”, ale zostają na liście (z oznaczeniem)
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
  const filteredDocuments = allDocuments
    .filter(doc => {
      const matchesSearch =
        doc.file_name.toLowerCase().includes(searchQuery.toLowerCase()) ||
        doc.category.toLowerCase().includes(searchQuery.toLowerCase()) ||
        (doc.message_body && doc.message_body.toLowerCase().includes(searchQuery.toLowerCase())) ||
        (!!doc.record?.counterparty && doc.record.counterparty.toLowerCase().includes(searchQuery.toLowerCase()))

      const matchesStatus =
        !filterStatus ||
        (filterStatus === 'to_verify'
          ? doc.status === 'to_verify' || doc.record?.verification === 'to_verify'
          : doc.status === filterStatus)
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

      return (
        matchesSearch &&
        matchesStatus &&
        matchesCategory &&
        matchesSource &&
        matchesProject &&
        matchesFolder &&
        matchesDate
      )
    })
    .sort((a, b) =>
      sortBy.endsWith('desc') ? sortValue(b).localeCompare(sortValue(a)) : sortValue(a).localeCompare(sortValue(b)),
    )

  const statusLabel = (status: string) =>
    (
      ({
        processed: 'Przetworzony',
        pending: 'Oczekuje',
        identified: 'Rozpoznany',
        received_from_whatsapp: 'Odebrany z WhatsApp',
        ...FLOW_STATUS_LABELS,
      }) as Record<string, string>
    )[status] ?? status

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
      invoice: 'Faktura',
      receipt: 'Paragon',
      contract: 'Umowa',
      protocol: 'Protokół',
      license: LT.categoryLabel,
      other: 'Inne',
      unknown: 'Nieznany',
      bank_statement: 'Wyciąg bankowy',
      policy: 'Polisa',
      note: 'Notatka',
      sales_invoice: 'Faktura sprzedaży',
      cost_invoice: 'Faktura kosztowa',
      non_accounting: 'Nie do księgowania',
      cash_report: 'Raport z kasy',
    }
    return categories[category] || category
  }

  const getSourceIcon = (source: string, category?: string) => {
    if (source === 'whatsapp') {
      return <MessageSquare className="h-4 w-4 text-green-700 dark:text-green-400" />
    }
    if (source === 'email') {
      return <Mail className="h-4 w-4 text-sky-700 dark:text-sky-400" />
    }
    if (source === 'bank') {
      return <Landmark className="h-4 w-4 text-blue-600" />
    }
    if (category === 'note') return <StickyNote className="h-4 w-4 text-amber-700 dark:text-amber-400" />
    if (category === 'policy') return <ShieldCheck className="h-4 w-4 text-indigo-600" />
    if (category === 'license') return <BadgeCheck className="h-4 w-4 text-emerald-700 dark:text-emerald-400" />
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
    const res = await fetch(`/api/documents/${id}/action`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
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
      toast.success(
        reject ? 'Odrzucono dokument. Zostaje w Moich dokumentach ze statusem „Odrzucony”.' : 'Przywrócono dokument.',
      )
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

  const handleFileSelect = async (files: FileList | File[] | null) => {
    if (!files) return
    // winmail.dat z Outlooka: zamiast niego pliki ze środka (PDF-y, zdjęcia…)
    const tnef = await expandTnefFiles(Array.from(files))
    if (tnef.unpacked)
      toast.info(
        `Rozpakowano winmail.dat (mail z Outlooka): ${tnef.unpacked} ${tnef.unpacked === 1 ? 'plik' : 'pliki/plików'}. Chcesz z nich projekt? Wyślij winmail.dat MiSCe spinaczem.`,
      )
    // Typ z rozszerzenia, gdy przeglądarka (Safari przy przeciąganiu) poda pusty
    let list = tnef.files.map(f => withEffectiveMime(f))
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
  const uploadDrop = useFileDrop(files => void handleFileSelect(files), { disabled: uploading })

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
    if (!response.ok || !data.success)
      throw new Error(
        data.error ||
          (response.status === 413 ? tooBigMessage(file?.name ?? 'Dokument') : 'Nie udało się przesłać dokumentu'),
      )
    if (data.warning) toast.warning(data.warning)
    if (data.policyMessage) toast.success(data.policyMessage)
    const d = data.document as DocumentRow | undefined
    const ti = data.taxInfo as
      { items: { period: string; tax_type: string; amount: number }[]; matched: number } | null | undefined
    if (data.duplicate) {
      toast.info(data.message, { duration: 12000 })
      return
    }
    // Plik zbiorczy: wiele faktur w jednym PDF rozdzielonych na osobne dokumenty
    if (data.bundle) {
      toast.success(data.message, { duration: 15000 })
      return
    }
    const cash = data.cash as
      { saved: number; duplicates: number; gross: number; months: string[]; error: string | null } | null | undefined
    if (cash) {
      const where = cash.months.map(m => `${m.slice(5)}/${m.slice(0, 4)}`).join(', ')
      if (cash.saved)
        toast.success(
          `${d?.file_name ?? 'Raport'}: sprzedaż z kasy ${money(cash.gross, 'UAH')} za ${where}. Sprawdź kwoty w Faktury → Sprzedaż.`,
          { duration: 10000 },
        )
      if (cash.duplicates)
        toast.info(
          `${d?.file_name ?? 'Raport'}: ${cash.duplicates === 1 ? 'ten raport już był zapisany' : `${cash.duplicates} raporty już były zapisane`}, nie dodano drugi raz.`,
        )
      if (cash.error)
        toast.warning(
          `${d?.file_name ?? 'Raport'}: ${cash.error} Skan jest w dokumentach, kwoty dodasz w Faktury → Sprzedaż → Sprzedaż z kasy.`,
          { duration: 12000 },
        )
      return
    }
    if (ti?.items?.length) {
      toast.success(
        `${d?.file_name ?? 'Dokument'}: informacja podatkowa od księgowej, jest w „Moje dokumenty” i w «Податки та ЄСВ». Do zapłaty: ${ti.items
          .map(
            i =>
              `${i.tax_type === 'PIT4' ? 'PIT-4' : i.tax_type} ${i.period.slice(5)}/${i.period.slice(0, 4)} ${money(i.amount, 'UAH')}`,
          )
          .join(', ')}.${ti.matched ? ` Przypisano przelewy z wyciągu: ${ti.matched}.` : ''}`,
        { duration: 10000 },
      )
    } else if (d?.tax_authority)
      toast.info(
        `${d.file_name}: dokument ${d.tax_authority === 'zus' ? 'ЄСВ' : 'податкової'}, jest na liście z oznaczeniem „Podatki” i w sekcji «Податки та ЄСВ»`,
      )
    if (d?.verification_status === 'to_verify')
      toast.warning(`${d.file_name}: do weryfikacji. ${d.verification_note ?? ''}`)
    // Rodzaj rozpoznany przez AI: mówimy jaki i gdzie go poprawić
    if (docKind === 'auto' && d?.document_type) {
      toast.info(
        `${d.file_name}: rozpoznano – ${getCategoryLabel(String(d.document_type))}. Inny rodzaj? Menu ⋯ przy dokumencie → „Zmień rodzaj”.`,
        { duration: 8000 },
      )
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
        if (rest.length)
          toast.error(
            `Te pliki nie wyglądają na wyciągi: ${rest.map(f => f.name).join(', ')}. Wybierz dla nich inny rodzaj dokumentu.`,
          )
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
            toast.error(`${file.name}: ${e instanceof Error ? e.message : 'nie udało się przesłać'}`, {
              duration: 10000,
            })
          }
        }
        const ok = uploadedFiles.length - failed.length
        if (ok)
          toast.success(`Przesłano ${ok} z ${uploadedFiles.length} ${uploadedFiles.length === 1 ? 'pliku' : 'plików'}`)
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

  return {
    activeCompany,
    viewMode,
    router,
    openEmailId,
    setOpenEmailId,
    documents,
    setDocuments,
    statements,
    setStatements,
    previews,
    setPreviews,
    statementAccount,
    setStatementAccount,
    loading,
    setLoading,
    searchQuery,
    setSearchQuery,
    previewDoc,
    setPreviewDoc,
    imageZoom,
    setImageZoom,
    imageRotation,
    setImageRotation,
    imageError,
    setImageError,
    filterStatus,
    setFilterStatus,
    filterCategory,
    setFilterCategory,
    filterSource,
    setFilterSource,
    filterDateFrom,
    setFilterDateFrom,
    filterDateTo,
    setFilterDateTo,
    showUploadModal,
    setShowUploadModal,
    uploadedFiles,
    setUploadedFiles,
    uploading,
    setUploading,
    records,
    setRecords,
    projects,
    setProjects,
    canFinance,
    setCanFinance,
    myAccess,
    canFleet,
    cashOn,
    cashPerm,
    canAddCash,
    cashierPanel,
    viewOwnOnly,
    canInvoice,
    canSiteProtocols,
    docKinds,
    linksDoc,
    setLinksDoc,
    filterProject,
    setFilterProject,
    filterFolder,
    setFilterFolder,
    folderDoc,
    setFolderDoc,
    stampSource,
    setStampSource,
    toWorker,
    setToWorker,
    canHr,
    manageFolders,
    setManageFolders,
    nextDoc,
    setNextDoc,
    docFolders,
    showFilters,
    setShowFilters,
    activeFilterCount,
    sortBy,
    setSortBy,
    docKind,
    setDocKind,
    manualKind,
    setManualKind,
    retypeDoc,
    setRetypeDoc,
    deleteImport,
    setDeleteImport,
    retypeValue,
    setRetypeValue,
    docComments,
    reloadDocComments,
    meta,
    setMeta,
    setMetaField,
    loadStatements,
    loadRecords,
    loadProjects,
    createProject,
    patchRecord,
    confirmRecord,
    moveToOwnCompany,
    deleteWhatsAppFile,
    deleteRecord,
    readTaxInfo,
    reanalyzing,
    setReanalyzing,
    reanalyzeRecord,
    invoicing,
    setInvoicing,
    invoiceFromDoc,
    moveDoc,
    setMoveDoc,
    projectName,
    openStatement,
    docParamDone,
    toVerifyCount,
    allDocuments,
    folderOf,
    folderCounts,
    folderChips,
    sortValue,
    filteredDocuments,
    statusLabel,
    getStatusBadge,
    getCategoryLabel,
    getSourceIcon,
    openPreview,
    docAction,
    setDocAction,
    forwardOpen,
    setForwardOpen,
    forwardPeople,
    setForwardPeople,
    forwardTo,
    setForwardTo,
    forwardNote,
    setForwardNote,
    docActionCall,
    previewToCost,
    previewReject,
    openForward,
    sendForward,
    closePreview,
    handleFileSelect,
    uploadDrop,
    defaultAccount,
    importStatements,
    resetUpload,
    uploadDocument,
    isNote,
    multiFile,
    isStatement,
    isCash,
    canSubmit,
    handleUpload,
  }
}

export type ClientDocuments = ReturnType<typeof useClientDocuments>

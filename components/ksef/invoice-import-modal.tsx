'use client'

import { APP_LOCALE } from '@/lib/country'
import { useEffect, useState } from 'react'
import Link from 'next/link'
import { KsefStatusCard } from '@/components/ksef/ksef-status-card'
import { KSEF_PORTAL_URL } from '@/lib/ksef/grant-target'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Checkbox } from '@/components/ui/checkbox'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Badge } from '@/components/ui/badge'
import { Progress } from '@/components/ui/progress'
import { Loader2, RefreshCw, History, CheckCircle2, AlertTriangle, Minimize2 } from 'lucide-react'
import { KsefInvoiceMetadataResponse } from '@/lib/types'
import { toast } from 'sonner'
import { handleKsefUnavailable } from '@/lib/ksef/unavailable-client'
import { useKsefConnectPrompt } from '@/components/ksef/ksef-connect-prompt'
import {
  type ChunkState,
  BULK_DONE_EVENT,
  askNotificationPermission,
  cancelBulk,
  clearNoConnection,
  pendingCount,
  resumeBulk,
  setModalOpen,
  startBulk,
  useKsefBulk,
} from '@/lib/ksef/bulk-import-store'
import { todayInCountry } from '@/lib/today'

/** Początek obowiązkowego KSeF 2.0 — od tej daty pobieramy „całą historię”. */
const KSEF_START = '2026-02-01'

const iso = (d: Date) => d.toISOString().slice(0, 10)
const today = () => todayInCountry()

/** Data przesunięta o n miesięcy (UTC, format RRRR-MM-DD). */
function addMonths(date: string, n: number): string {
  const d = new Date(`${date}T00:00:00Z`)
  d.setUTCMonth(d.getUTCMonth() + n)
  return iso(d)
}
function addDays(date: string, n: number): string {
  const d = new Date(`${date}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + n)
  return iso(d)
}
const daysBetween = (a: string, b: string) =>
  (new Date(`${b}T00:00:00Z`).getTime() - new Date(`${a}T00:00:00Z`).getTime()) / 86400000

/** Okresy po maks. 3 miesiące (tyle przyjmuje KSeF w jednym zapytaniu). */
function splitIntoQuarters(from: string, to: string): Array<{ from: string; to: string }> {
  const out: Array<{ from: string; to: string }> = []
  let cur = from
  while (cur <= to) {
    const end = addDays(addMonths(cur, 3), -1)
    const chunkTo = end < to ? end : to
    out.push({ from: cur, to: chunkTo })
    cur = addDays(chunkTo, 1)
  }
  return out
}
const pl = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString(APP_LOCALE, { timeZone: 'UTC' })

type XmlStatus = {
  total: number
  withXml: number
  missing: number
  failed: number
  running: boolean
  note: string | null
}

interface InvoiceImportModalProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  onImport: (invoices: any[]) => Promise<void>
  /** Po pobraniu bezpośrednio do bazy („Pobierz ostatnie”, „Pobierz wszystko”) */
  onSynced?: () => void
  companyId?: string
  companyName?: string
}

export function InvoiceImportModal({
  open,
  onOpenChange,
  onImport,
  onSynced,
  companyId,
  companyName,
}: InvoiceImportModalProps) {
  const [dateFrom, setDateFrom] = useState(() => addDays(addMonths(today(), -3), 1))
  const [dateTo, setDateTo] = useState(today)
  const [recentBusy, setRecentBusy] = useState(false)
  /** „Pobierz wszystko z okresu” trwa poza oknem (lib/ksef/bulk-import-store): przeżywa zamknięcie okna i zmianę strony */
  const { job } = useKsefBulk()
  const ownJob = job && job.companyId === companyId ? job : null
  /** Import innej firmy w toku – dla tej firmy start czeka, aż tamten się skończy */
  const otherBusy = !!job && job.busy && job.companyId !== companyId
  const chunks = ownJob?.chunks ?? null
  const bulkBusy = !!ownJob?.busy
  const waitInfo = ownJob?.waitInfo ?? null
  /** Błąd, którego ponawianie nic nie da (brak uprawnień, KSeF nieskonfigurowany) */
  const [localBlocker, setBlocker] = useState<string | null>(null)
  const blocker = localBlocker ?? ownJob?.blocker ?? null
  useEffect(() => {
    setModalOpen(open)
  }, [open])
  useEffect(() => () => setModalOpen(false), [])
  /** Status integracji KSeF firmy: undefined = sprawdzam, null = brak konfiguracji */
  const [ksefStatus, setKsefStatus] = useState<string | null | undefined>(undefined)
  useEffect(() => {
    if (!open || !companyId) return
    let off = false
    setKsefStatus(undefined)
    fetch(`/api/integrations/ksef?company_id=${encodeURIComponent(companyId)}`, { cache: 'no-store' })
      .then(r => r.json())
      .then(d => !off && setKsefStatus(d?.integration?.connection_status ?? null))
      .catch(() => !off && setKsefStatus('unknown'))
    return () => {
      off = true
    }
  }, [open, companyId])
  // KSeF nieskonfigurowany albo bez uprawnień: zamiast importu od razu konfiguracja
  const needsSetup =
    ksefStatus === null ||
    ksefStatus === 'not_configured' ||
    ksefStatus === 'not_connected' ||
    ksefStatus === 'no_permission' ||
    ksefStatus === 'waiting_for_permissions' ||
    (!!blocker && /nie jest skonfigurowany/i.test(blocker))
  const rangeTooLong = daysBetween(dateFrom, dateTo) > 92

  /** Pełna treść faktur (XML z pozycjami): pobiera się w tle po każdym imporcie, tu tylko postęp. */
  const [xml, setXml] = useState<XmlStatus | null>(null)
  const loadXml = async (start = false) => {
    if (!companyId) return
    try {
      const r = await fetch(
        `/api/ksef/inbox/xml-status?company_id=${encodeURIComponent(companyId)}${start ? '&start=1' : ''}`,
        { cache: 'no-store' },
      )
      if (r.ok) setXml(await r.json())
    } catch {
      /* postęp jest tylko informacją */
    }
  }
  useEffect(() => {
    if (!open || !companyId || needsSetup || ksefStatus === undefined) return
    void loadXml(true)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, companyId, needsSetup, ksefStatus])
  const xmlActive = !!xml && (xml.running || xml.missing > 0)
  useEffect(() => {
    if (!open || !xmlActive) return
    const t = setInterval(() => void loadXml(), 10_000)
    return () => clearInterval(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, xmlActive, companyId])

  const setFromStart = () => {
    setDateFrom(KSEF_START)
    setDateTo(today())
  }

  const ksefConnect = useKsefConnectPrompt()
  const postSync = async (body: Record<string, unknown>) => {
    const res = await fetch('/api/ksef/inbox/sync', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ company_id: companyId, ...body }),
    })
    const json = await res.json().catch(() => ({}))
    return { res, json }
  }

  /** „Pobierz ostatnie” — od ostatnio pobranej faktury (sprzedaż i zakupy osobno) do teraz. */
  const handleRecent = async () => {
    if (!companyId) return
    setRecentBusy(true)
    try {
      const { json } = await postSync({ mode: 'recent' })
      if (json.noConnection) {
        // Firma bez połączenia z KSeF: od razu okno „Połącz z KSeF”, po połączeniu pobieranie rusza samo
        ksefConnect.prompt(() => void handleRecent())
        return
      }
      if (json.noPermission || json.status === 'skipped') {
        setBlocker(json.message || json.error || 'Nie można pobrać faktur z KSeF')
        toast.error('Nie pobrano faktur: brak dostępu do KSeF dla tej firmy')
      } else if (json.unavailable) handleKsefUnavailable(companyId, json.message)
      else if (json.rateLimited) toast.warning(json.message)
      else if (json.status === 'ok')
        toast.success(json.created ? `Pobrano ${json.created} nowych faktur z KSeF` : 'Brak nowych faktur w KSeF')
      else if (json.status === 'partial')
        toast.warning(`Pobrano częściowo (nowych: ${json.created}). ${json.message ?? ''}`)
      else toast.error(json.message || json.error || 'Nie udało się pobrać faktur')
      onSynced?.()
      void loadXml(true)
    } finally {
      setRecentBusy(false)
    }
  }

  /** „Pobierz wszystko” — cały okres paczkami po 3 miesiące, z postępem (trwa też po zamknięciu okna). */
  const runBulk = () => {
    if (!companyId) return
    if (dateFrom > dateTo) {
      toast.error('Data „od” jest późniejsza niż „do”')
      return
    }
    setBlocker(null)
    const list: ChunkState[] = splitIntoQuarters(dateFrom, dateTo).map(c => ({ ...c, status: 'waiting' as const }))
    void startBulk(companyId, companyName, list)
  }
  const retryFailed = () => {
    setBlocker(null)
    resumeBulk()
  }
  /** „Zminimalizuj – pracuj dalej”: okno się chowa, postęp widać w małym wskaźniku na dole ekranu. */
  const minimize = () => {
    askNotificationPermission()
    onOpenChange(false)
    toast.info('Pobieranie z KSeF trwa dalej. Postęp widać na dole ekranu – możesz pracować w programie.')
  }
  // Firma bez połączenia z KSeF: okno „Połącz z KSeF”, po połączeniu pobieranie wznawia się samo
  useEffect(() => {
    if (!open || !ownJob?.noConnection) return
    clearNoConnection()
    ksefConnect.prompt(() => resumeBulk())
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, ownJob?.noConnection])
  // Koniec importu (także gdy okno było zamknięte): odśwież listy i postęp pełnej treści
  useEffect(() => {
    const onDone = (e: Event) => {
      if ((e as CustomEvent).detail?.companyId !== companyId) return
      onSynced?.()
      void loadXml(true)
    }
    window.addEventListener(BULK_DONE_EVENT, onDone)
    return () => window.removeEventListener(BULK_DONE_EVENT, onDone)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [companyId, onSynced])
  const doneCount = chunks?.filter(c => c.status === 'done').length ?? 0
  const [subjectType, setSubjectType] = useState('Both')
  const [loading, setLoading] = useState(false)
  const [fetching, setFetching] = useState(false)
  const [metadata, setMetadata] = useState<KsefInvoiceMetadataResponse | null>(null)
  const [selectedInvoices, setSelectedInvoices] = useState<Set<string>>(new Set())

  const handleFetchMetadata = async () => {
    setFetching(true)
    try {
      const response = await fetch('/api/ksef/invoices/metadata', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          dateFrom,
          dateTo,
          subjectType,
          companyId,
        }),
      })

      const data = await response.json()

      if (!response.ok) {
        if (data.noPermission || response.status === 409) setBlocker(data.error)
        throw new Error(data.error || data.message || 'Błąd pobierania faktur z KSeF')
      }
      setBlocker(null)

      if (data.message && (!data.invoices || data.invoices.length === 0)) {
        toast.warning(data.message)
        setMetadata({ invoices: [], totalCount: 0, pageCount: 0, currentPage: 1, pageSize: 50 })
        return
      }

      setMetadata(data as KsefInvoiceMetadataResponse)
      toast.success(`Znaleziono ${data.invoices.length} faktur`)
    } catch (error) {
      console.error('Fetch metadata error:', error)
      toast.error((error as any).message || 'Błąd pobierania faktur z KSeF')
    } finally {
      setFetching(false)
    }
  }

  const handleSelectAll = (checked: boolean) => {
    if (checked && metadata) {
      const newSelected = new Set(metadata.invoices.filter(inv => !inv.isAlreadyImported).map(inv => inv.ksefNumber))
      setSelectedInvoices(newSelected)
    } else {
      setSelectedInvoices(new Set())
    }
  }

  const handleSelectOne = (ksefNumber: string, checked: boolean) => {
    const newSelected = new Set(selectedInvoices)
    if (checked) {
      newSelected.add(ksefNumber)
    } else {
      newSelected.delete(ksefNumber)
    }
    setSelectedInvoices(newSelected)
  }

  const handleImport = async () => {
    if (selectedInvoices.size === 0) {
      toast.error('Wybierz co najmniej jedną fakturę')
      return
    }

    setLoading(true)
    try {
      // Pass full invoice objects, not just ksefNumbers
      const selectedFull = metadata!.invoices.filter(
        inv => selectedInvoices.has(inv.ksefNumber) && !inv.isAlreadyImported,
      )
      await onImport(selectedFull as any[])
      toast.success(`Zaimportowano ${selectedFull.length} faktur. Pełna treść z pozycjami pobiera się w tle.`)
      onOpenChange(false)
      setSelectedInvoices(new Set())
      setMetadata(null)
    } catch (error) {
      console.error('Import error:', error)
      toast.error('Błąd importu faktur')
    } finally {
      setLoading(false)
    }
  }

  const formatCurrency = (amount: number) => {
    return amount.toLocaleString(APP_LOCALE, {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })
  }

  const getSubjectTypeBadge = (subjectType: string) => {
    if (subjectType === 'Subject1') {
      return (
        <Badge variant="outline" className="bg-green-50">
          Sprzedaż
        </Badge>
      )
    }
    return (
      <Badge variant="outline" className="bg-blue-50">
        Zakupy
      </Badge>
    )
  }

  return (
    <>
      {ksefConnect.dialog}
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="w-[95vw] max-w-[95vw] sm:max-w-5xl max-h-[90vh] overflow-y-auto overflow-x-hidden">
          <DialogHeader>
            <DialogTitle>Importuj faktury z KSeF</DialogTitle>
            <DialogDescription>Wybierz okres i typ faktur do importu z Krajowego Systemu e-Faktur</DialogDescription>
          </DialogHeader>

          <div className="min-w-0 space-y-6">
            {needsSetup && companyId && (
              <div className="space-y-4">
                <div className="rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
                  <p className="font-medium">Najpierw połącz firmę z KSeF</p>
                  <ol className="mt-2 list-decimal space-y-1 pl-5">
                    <li>
                      Klient loguje się do{' '}
                      <a href={KSEF_PORTAL_URL} target="_blank" rel="noreferrer" className="font-medium underline">
                        Aplikacji Podatnika KSeF
                      </a>{' '}
                      i w „Tokeny → Generuj token” tworzy token firmy (przeglądanie i wystawianie faktur), a potem
                      wkleja go w Integracje → KSeF. Szybciej: „Połącz z KSeF” w kreatorze KSeF (Profil Zaufany) – token
                      powstanie sam.
                    </li>
                    <li>Potem kliknij poniżej „Sprawdź połączenie”. Po połączeniu możesz od razu pobrać faktury.</li>
                  </ol>
                  <Link href="/integrations/ksef" className="mt-2 inline-block font-medium underline">
                    Pełna instrukcja ze zrzutami ekranu
                  </Link>
                </div>
                <KsefStatusCard
                  companyId={companyId}
                  onStatus={st => {
                    setKsefStatus(st)
                    if (st === 'connected' || st === 'permissions_granted') setBlocker(null)
                  }}
                />
              </div>
            )}

            {!needsSetup && (
              <>
                {blocker && (
                  <div
                    role="alert"
                    className="flex gap-3 rounded-lg border border-red-300 bg-red-50 p-4 text-sm text-red-900 dark:border-red-900 dark:bg-red-950/40 dark:text-red-200"
                  >
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                    <div className="space-y-1">
                      <p className="font-medium">Nie można pobrać faktur z KSeF</p>
                      <p>{blocker}</p>
                      {/uprawnie/i.test(blocker) && (
                        <a
                          href="https://ap.ksef.mf.gov.pl/web/"
                          target="_blank"
                          rel="noreferrer"
                          className="inline-block font-medium underline"
                        >
                          Otwórz Aplikację Podatnika KSeF, aby nadać uprawnienia
                        </a>
                      )}
                    </div>
                  </div>
                )}

                {/* Pełna treść faktur (pozycje) */}
                {xml && xml.total > 0 && (
                  <div className="space-y-2 rounded-lg border border-border p-4 text-sm">
                    {xml.missing === 0 && !xml.running ? (
                      <p className="flex items-center gap-2">
                        <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-700 dark:text-emerald-400" />
                        <span>
                          Pełna treść z pozycjami: <strong>{xml.withXml}</strong> z {xml.total} faktur
                          {xml.failed > 0 && (
                            <span className="text-amber-700 dark:text-amber-400"> · {xml.failed} KSeF nie oddał</span>
                          )}
                        </span>
                      </p>
                    ) : (
                      <>
                        <div className="flex items-center justify-between gap-2">
                          <span className="flex items-center gap-2">
                            <Loader2 className="h-4 w-4 shrink-0 animate-spin" />
                            Pobieram pełną treść faktur (pozycje): <strong>{xml.withXml}</strong> z {xml.total}
                          </span>
                          <span className="text-muted-foreground">zostało {xml.missing}</span>
                        </div>
                        <Progress value={(xml.withXml / Math.max(1, xml.total)) * 100} />
                        <p className="text-xs text-muted-foreground">
                          {xml.note ? `${xml.note}. ` : ''}Dzieje się samo w tle, możesz zamknąć to okno.
                        </p>
                      </>
                    )}
                  </div>
                )}

                {/* Szybkie: od ostatnio pobranej */}
                <div className="flex flex-col gap-3 rounded-lg border border-border p-4 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <p className="font-medium">Pobierz ostatnie</p>
                    <p className="text-sm text-muted-foreground">
                      Sprawdza, kiedy ostatnio pobrano sprzedaż i zakupy, i pobiera tylko nowe faktury. Dzieje się to
                      też automatycznie po wejściu w Panel klienta (najwyżej co 15 minut).
                    </p>
                  </div>
                  <Button onClick={handleRecent} disabled={recentBusy || bulkBusy || !companyId} className="shrink-0">
                    {recentBusy ? (
                      <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    ) : (
                      <RefreshCw className="mr-2 h-4 w-4" />
                    )}
                    Pobierz ostatnie
                  </Button>
                </div>

                {/* Okres / cała historia */}
                <div className="space-y-4 rounded-lg border border-border p-4">
                  <div>
                    <p className="font-medium">Pobierz okres lub całą historię</p>
                    <p className="text-sm text-muted-foreground">
                      KSeF wydaje faktury za najwyżej 3 miesiące naraz. Dłuższy okres pobierzemy po kolei, w paczkach po
                      3 miesiące.
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Button type="button" variant="outline" size="sm" onClick={setFromStart} disabled={bulkBusy}>
                      Od początku KSeF ({pl(KSEF_START)})
                    </Button>
                  </div>
                  <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                    <div>
                      <label className="text-sm font-medium">Od</label>
                      <Input
                        type="date"
                        value={dateFrom}
                        max={dateTo}
                        onChange={e => setDateFrom(e.target.value)}
                        className="mt-1"
                        disabled={bulkBusy}
                      />
                    </div>
                    <div>
                      <label className="text-sm font-medium">Do</label>
                      <Input
                        type="date"
                        value={dateTo}
                        max={today()}
                        onChange={e => setDateTo(e.target.value)}
                        className="mt-1"
                        disabled={bulkBusy}
                      />
                    </div>
                    <div>
                      <label className="text-sm font-medium">Typ faktur (podgląd)</label>
                      <Select value={subjectType} onValueChange={setSubjectType}>
                        <SelectTrigger className="mt-1">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="Subject1">Sprzedaż</SelectItem>
                          <SelectItem value="Subject2">Zakupy</SelectItem>
                          <SelectItem value="Both">Oba</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <Button
                      variant="outline"
                      onClick={handleFetchMetadata}
                      disabled={fetching || bulkBusy || rangeTooLong}
                      title={rangeTooLong ? 'Podgląd działa dla okresu do 3 miesięcy' : undefined}
                    >
                      {fetching && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                      {fetching ? 'Pobieranie...' : 'Podejrzyj i wybierz faktury'}
                    </Button>
                    {bulkBusy ? (
                      <Button variant="secondary" onClick={cancelBulk}>
                        <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                        Zatrzymaj
                      </Button>
                    ) : (
                      <Button
                        onClick={runBulk}
                        disabled={!companyId || fetching || otherBusy}
                        title={otherBusy ? 'Trwa pobieranie z KSeF dla innej firmy' : undefined}
                      >
                        <History className="mr-2 h-4 w-4" />
                        Pobierz wszystko z okresu
                      </Button>
                    )}
                  </div>
                  {rangeTooLong && (
                    <p className="text-xs text-muted-foreground">
                      Okres dłuższy niż 3 miesiące: użyj „Pobierz wszystko z okresu” (sprzedaż i zakupy, wszystkie
                      faktury).
                    </p>
                  )}

                  {otherBusy && job && (
                    <p className="text-xs text-amber-700 dark:text-amber-400">
                      Trwa pobieranie z KSeF dla firmy {job.companyName || 'wybranej wcześniej'}. Nowy import zaczniesz
                      po jego zakończeniu.
                    </p>
                  )}
                  {bulkBusy && (
                    <div className="flex flex-col gap-2 rounded-md border border-emerald-300 bg-emerald-50 p-3 text-sm text-emerald-900 sm:flex-row sm:items-center sm:justify-between dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200">
                      <span>Pobieranie może potrwać kilkanaście minut. Nie musisz czekać przy tym oknie.</span>
                      <Button size="sm" variant="outline" className="shrink-0 bg-background" onClick={minimize}>
                        <Minimize2 className="mr-2 h-4 w-4" />
                        Zminimalizuj – pracuj dalej
                      </Button>
                    </div>
                  )}
                  {chunks && (
                    <div className="space-y-2">
                      <div className="flex items-center justify-between text-sm">
                        <span>
                          Postęp: {doneCount} z {chunks.length} okresów · nowych faktur:{' '}
                          <strong>{chunks.reduce((s, c) => s + (c.created ?? 0), 0)}</strong>
                        </span>
                        {!bulkBusy && (chunks.some(c => c.status === 'error') || pendingCount(ownJob) > 0) && (
                          <Button size="sm" variant="outline" onClick={retryFailed}>
                            {pendingCount(ownJob) > 0 ? 'Wznów pobieranie' : 'Ponów nieudane'}
                          </Button>
                        )}
                      </div>
                      <Progress value={(doneCount / chunks.length) * 100} />
                      {waitInfo && <p className="text-xs text-amber-700 dark:text-amber-400">{waitInfo}</p>}
                      <ul className="max-h-40 space-y-1 overflow-y-auto text-xs">
                        {chunks.map(c => (
                          <li key={c.from} className="flex items-center gap-2">
                            {c.status === 'done' && (
                              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-700 dark:text-emerald-400" />
                            )}
                            {c.status === 'running' && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                            {c.status === 'error' && <AlertTriangle className="h-3.5 w-3.5 text-red-600" />}
                            {c.status === 'waiting' && <span className="h-3.5 w-3.5 rounded-full border" />}
                            <span className="tabular-nums">
                              {pl(c.from)} – {pl(c.to)}
                            </span>
                            {c.status === 'done' && (
                              <span className="text-muted-foreground">
                                w KSeF {c.fetched}, nowych {c.created}
                              </span>
                            )}
                            {c.message && <span className="text-red-600">{c.message}</span>}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>

                {/* Results Section */}
                {metadata && (
                  <div className="space-y-3">
                    <div className="flex items-center justify-between">
                      <p className="text-sm text-muted-foreground">
                        Znaleziono <strong>{metadata.invoices.length}</strong> faktur
                        {metadata.invoices.some(inv => inv.isAlreadyImported) && (
                          <span className="ml-2">
                            ({metadata.invoices.filter(inv => inv.isAlreadyImported).length} już zaimportowanych)
                          </span>
                        )}
                      </p>
                      <label
                        htmlFor="ksef-import-select-all"
                        className="flex shrink-0 cursor-pointer select-none items-center gap-2 text-sm font-medium"
                      >
                        Zaznacz wszystkie
                        <Checkbox
                          id="ksef-import-select-all"
                          checked={
                            selectedInvoices.size > 0 &&
                            selectedInvoices.size === metadata.invoices.filter(inv => !inv.isAlreadyImported).length
                          }
                          onCheckedChange={v => handleSelectAll(v === true)}
                          disabled={metadata.invoices.every(inv => inv.isAlreadyImported)}
                        />
                      </label>
                    </div>

                    <div className="max-h-[50vh] overflow-y-auto overflow-x-hidden rounded-lg border border-border">
                      <Table className="table-fixed">
                        <TableHeader className="sticky top-0">
                          <TableRow className="bg-muted/50">
                            <TableHead className="w-10"></TableHead>
                            <TableHead className="w-[26%]">Nr faktury</TableHead>
                            <TableHead className="w-28">Data</TableHead>
                            <TableHead>Sprzedawca</TableHead>
                            <TableHead className="w-32 text-right">Brutto</TableHead>
                            <TableHead className="w-24">Typ</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {metadata.invoices.map(invoice => (
                            <TableRow
                              key={invoice.ksefNumber}
                              className={invoice.isAlreadyImported ? 'opacity-50' : ''}
                            >
                              <TableCell>
                                <Checkbox
                                  checked={selectedInvoices.has(invoice.ksefNumber)}
                                  onCheckedChange={checked => handleSelectOne(invoice.ksefNumber, checked as boolean)}
                                  disabled={invoice.isAlreadyImported}
                                />
                              </TableCell>
                              <TableCell className="truncate font-medium" title={invoice.invoiceNumber}>
                                {invoice.invoiceNumber}
                                {invoice.isAlreadyImported && (
                                  <Badge variant="secondary" className="ml-2 text-xs">
                                    Zaimportowana
                                  </Badge>
                                )}
                              </TableCell>
                              <TableCell>{new Date(invoice.issueDate).toLocaleDateString(APP_LOCALE)}</TableCell>
                              <TableCell className="text-sm">
                                <div className="truncate" title={invoice.sellerName}>
                                  {invoice.sellerName}
                                </div>
                              </TableCell>
                              <TableCell className="whitespace-nowrap text-right tabular-nums">
                                {formatCurrency(invoice.grossAmount)} zł
                              </TableCell>
                              <TableCell>{getSubjectTypeBadge(invoice.subject_type)}</TableCell>
                            </TableRow>
                          ))}
                        </TableBody>
                      </Table>
                    </div>
                  </div>
                )}
              </>
            )}
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => (bulkBusy ? minimize() : onOpenChange(false))}>
              {bulkBusy ? 'Zminimalizuj' : 'Zamknij'}
            </Button>
            <Button onClick={handleImport} disabled={loading || !metadata || selectedInvoices.size === 0}>
              {loading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Importuj {selectedInvoices.size > 0 && `(${selectedInvoices.size})`}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}

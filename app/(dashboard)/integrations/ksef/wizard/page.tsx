'use client'

import { APP_TIME_ZONE } from '@/lib/country'
import { KSEF_GRANT_TARGET } from '@/lib/ksef/grant-target'
import { KsefPermissionsCard } from '@/components/ksef/ksef-permissions-card'
import { useState, useEffect } from 'react'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Alert, AlertDescription } from '@/components/ui/alert'
import {
  CheckCircle2,
  XCircle,
  AlertTriangle,
  Clock,
  Shield,
  FileText,
  RefreshCw,
  ArrowLeft,
  Loader2,
  Download,
  Link2,
  Copy,
  ChevronRight,
  ArrowRight,
} from 'lucide-react'
import Link from 'next/link'
import { useApp } from '@/lib/context'
import { toast } from 'sonner'
import { KSEF_SUBJECTS, KSEF_SUBJECT_LABEL, type KsefSubject } from '@/lib/ksef/subjects'
import { KsefConnectDialog } from '@/components/ksef/ksef-connect-panel'
import { SEND_MISSING_TEXT, SEND_OWN_MISSING_TEXT } from '@/components/ksef/ksef-access-card'

const KSEF_FIRST_DAY = '2026-02-01'
const todayIso = () => new Date().toLocaleDateString('sv-SE', { timeZone: APP_TIME_ZONE })
const monthStartIso = () => `${todayIso().slice(0, 8)}01`

/** Opisy typów faktur w kreatorze (krok 3) */
const SUBJECT_HINT: Record<KsefSubject, string> = {
  Subject1: 'Faktury wystawione przez firmę',
  Subject2: 'Faktury kosztowe, w których firma jest nabywcą',
  Subject3: 'Firma jest na fakturze jako np. odbiorca, płatnik albo członek grupy VAT – nie liczy się sama jako koszt',
  SubjectAuthorized: 'Firma jest upoważniona do faktury (np. przedstawiciel) – nie liczy się sama jako koszt',
}

type ConnectionStatus = 'not_connected' | 'connected' | 'auth_error' | 'no_permission' | 'test_mode'
type ConfigurationStep = 'company' | 'office' | 'scope' | 'instruction' | 'status'
type ConfigStatus = 'not_started' | 'instruction_sent' | 'waiting_approval' | 'approved' | 'connected' | 'error'

const CONFIG_STATUS_CONFIG: Record<ConfigStatus, { label: string; color: string; icon: typeof CheckCircle2 }> = {
  not_started: { label: 'Nie rozpoczęto', color: 'bg-gray-100 text-gray-700', icon: Clock },
  instruction_sent: { label: 'Instrukcja wysłana', color: 'bg-blue-100 text-blue-700', icon: FileText },
  waiting_approval: { label: 'Czekamy na uprawnienia', color: 'bg-amber-100 text-amber-700', icon: AlertTriangle },
  approved: { label: 'Uprawnienia nadane', color: 'bg-green-100 text-green-700', icon: CheckCircle2 },
  connected: {
    label: 'Połączenie OK',
    color: 'bg-green-500/10 text-green-700 dark:text-green-400',
    icon: CheckCircle2,
  },
  error: { label: 'Błąd połączenia', color: 'bg-red-100 text-red-700', icon: XCircle },
}

export default function KsefConfigWizardPage() {
  const { activeCompany } = useApp()
  const [currentStep, setCurrentStep] = useState<ConfigurationStep>('company')
  const [configStatus, setConfigStatus] = useState<ConfigStatus>('not_started')
  const [receiveInvoices, setReceiveInvoices] = useState(true)
  const [sendInvoices, setSendInvoices] = useState(false)
  // Czy firma ma czym wysyłać faktury do KSeF (token z uprawnieniem do wystawiania) – z /api/ksef/credentials
  const [sendMissing, setSendMissing] = useState<boolean | null>(null)
  const [sendMissingText, setSendMissingText] = useState('')
  const [isLoading, setIsLoading] = useState(false)
  const [integration, setIntegration] = useState<any>(null)
  // Krok 3: które faktury pobierać i od kiedy
  const [subjects, setSubjects] = useState<KsefSubject[]>([...KSEF_SUBJECTS])
  const [startMode, setStartMode] = useState<'all' | 'month' | 'date'>('all')
  const [startDate, setStartDate] = useState(monthStartIso())
  const [savingSettings, setSavingSettings] = useState(false)
  const [connectOpen, setConnectOpen] = useState(false)
  const [clientLink, setClientLink] = useState<string | null>(null)

  // /integrations/ksef/wizard?polacz=1 – od razu okno „Połącz z KSeF”
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get('polacz') === '1') setConnectOpen(true)
  }, [])

  useEffect(() => {
    if (activeCompany?.id) {
      fetchIntegrationStatus()
    }
  }, [activeCompany?.id])

  const loadSendAccess = (companyId: string) => {
    fetch(`/api/ksef/credentials?companyId=${encodeURIComponent(companyId)}`, { cache: 'no-store' })
      .then(r => (r.ok ? r.json() : null))
      .then(d => {
        if (!d?.success) return
        setSendMissing(!!d.sendMissing)
        setSendMissingText(d.sendOwnTokenOnly ? SEND_OWN_MISSING_TEXT : SEND_MISSING_TEXT)
      })
      .catch(() => undefined)
  }

  const fetchIntegrationStatus = async () => {
    if (!activeCompany?.id) return
    loadSendAccess(activeCompany.id)
    try {
      const response = await fetch(`/api/integrations/ksef?company_id=${activeCompany.id}`)
      if (response.ok) {
        const data = await response.json()
        setIntegration(data.integration)
        const saved = data.integration?.sync_subject_types as KsefSubject[] | null | undefined
        setSubjects(saved?.length ? KSEF_SUBJECTS.filter(x => saved.includes(x)) : [...KSEF_SUBJECTS])
        const sd = data.integration?.sync_start_date as string | null | undefined
        if (!sd) setStartMode('all')
        else {
          setStartMode(sd === monthStartIso() ? 'month' : 'date')
          setStartDate(sd)
        }

        // Determine current status based on integration state
        if (data.integration?.connection_status === 'connected') {
          // Connected is only "success" if there are actual permissions
          const hasPermissions = data.integration?.can_receive_invoices || data.integration?.can_send_invoices
          if (hasPermissions) {
            setConfigStatus('connected')
            setReceiveInvoices(data.integration?.can_receive_invoices ?? false)
            setSendInvoices(data.integration?.can_send_invoices ?? false)
          } else {
            // Connected but no permissions - show as "waiting for approval"
            setConfigStatus('waiting_approval')
          }
        } else if (data.integration?.enabled) {
          setConfigStatus('approved')
        }
      }
    } catch (error) {
      console.error('Error fetching integration:', error)
    }
  }

  const toggleSubject = (x: KsefSubject) =>
    setSubjects(prev =>
      prev.includes(x) ? prev.filter(y => y !== x) : KSEF_SUBJECTS.filter(y => y === x || prev.includes(y)),
    )

  const handleSaveSyncSettings = async () => {
    if (!activeCompany?.id) return
    if (!subjects.length) {
      toast.error('Zaznacz co najmniej jeden typ faktur')
      return
    }
    const start = startMode === 'all' ? null : startMode === 'month' ? monthStartIso() : startDate
    setSavingSettings(true)
    try {
      const res = await fetch('/api/integrations/ksef', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          company_id: activeCompany.id,
          action: 'save_sync_settings',
          sync_subject_types: subjects.length === KSEF_SUBJECTS.length ? null : subjects,
          sync_start_date: start,
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || 'Nie udało się zapisać ustawień')
      toast.success('Ustawienia pobierania zapisane')
      // Połączona firma: od razu pobierz faktury wybranych typów (od daty startu albo od ostatnio pobranej)
      if (configStatus === 'connected') {
        const sync = await fetch('/api/ksef/inbox/sync', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ company_id: activeCompany.id, mode: 'recent' }),
        })
        const r = await sync.json().catch(() => ({}))
        if (sync.ok) toast.success(`Pobrano z KSeF: ${r.fetched ?? 0}, nowych ${r.created ?? 0}`)
        else toast.warning(r.message || r.error || 'Pobieranie z KSeF nie powiodło się – spróbuj później')
      }
      fetchIntegrationStatus()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setSavingSettings(false)
    }
  }

  const handleSendInstruction = async () => {
    if (!activeCompany?.id) return
    setIsLoading(true)
    try {
      const res = await fetch('/api/ksef/auth/generate-link', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ company_id: activeCompany.id }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok || !data.authUrl) throw new Error(data.error || 'Nie udało się utworzyć linku')
      setClientLink(data.authUrl)
      try {
        await navigator.clipboard.writeText(data.authUrl)
        toast.success('Link skopiowany – wyślij go klientowi (ważny 24 godziny)')
      } catch {
        toast.success('Link gotowy – skopiuj go poniżej i wyślij klientowi')
      }
      setConfigStatus('instruction_sent')
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setIsLoading(false)
    }
  }

  const handleApprovalConfirmed = () => {
    setConfigStatus('waiting_approval')
    toast.success('Status zaktualizowany na: czekamy na uprawnienia')
  }

  const handleTestConnection = async () => {
    setIsLoading(true)
    try {
      const response = await fetch('/api/integrations/ksef', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          company_id: activeCompany?.id,
          action: 'test_connection',
        }),
      })
      const data = await response.json()
      if (data.success) {
        // Check if there are actual permissions
        const hasPermissions = data.canReceiveInvoices || data.canSendInvoices
        if (hasPermissions) {
          setConfigStatus('connected')
          setReceiveInvoices(data.canReceiveInvoices ?? false)
          setSendInvoices(data.canSendInvoices ?? false)
          toast.success('Połączenie z KSeF powiodło się!')
        } else {
          // Connected but no permissions
          setConfigStatus('waiting_approval')
          toast.warning(
            'Logowanie działa, ale brak uprawnień do faktur. Połącz firmę jeszcze raz przez „Połącz z KSeF”.',
          )
        }
      } else {
        setConfigStatus('error')
        toast.error(data.error || 'Błąd połączenia')
      }
    } catch (error) {
      setConfigStatus('error')
      toast.error('Błąd testu połączenia')
    } finally {
      setIsLoading(false)
      // Refresh status after test
      setTimeout(fetchIntegrationStatus, 500)
    }
  }

  if (!activeCompany) {
    return (
      <div className="p-6">
        <Alert>
          <AlertTriangle className="h-4 w-4" />
          <AlertDescription>Wybierz firmę aby skonfigurować integrację KSeF</AlertDescription>
        </Alert>
      </div>
    )
  }

  const statusConfig = CONFIG_STATUS_CONFIG[configStatus]
  const StatusIcon = statusConfig.icon

  return (
    <div className="space-y-6 pb-6">
      {/* Header */}
      <div>
        <Link href="/integrations">
          <Button variant="ghost" size="sm" className="mb-4">
            <ArrowLeft className="h-4 w-4 mr-2" />
            Wróć do integracji
          </Button>
        </Link>
        <h1 className="text-3xl font-bold">Konfiguracja KSeF</h1>
        <p className="text-muted-foreground mt-2">Krok po kroku połącz firmę z KSeF jej własnym tokenem</p>
      </div>

      {/* Status Bar */}
      <Card>
        <CardContent className="p-6">
          <div className="flex items-center justify-between">
            <div className="flex-1">
              <p className="text-sm text-muted-foreground mb-2">Aktualny status</p>
              <div className="flex items-center gap-2">
                <div className={`p-2 rounded-lg ${statusConfig.color}`}>
                  <StatusIcon className="h-5 w-5" />
                </div>
                <div>
                  <p className="font-medium">{statusConfig.label}</p>
                </div>
              </div>
            </div>
            {configStatus === 'connected' && (
              <div className="text-right">
                <div className="p-3 rounded-lg bg-green-50 border border-green-200">
                  <p className="text-xs text-green-700 font-medium mb-1">✓ Gotowe do użytku</p>
                  <div className="flex flex-wrap justify-end gap-2">
                    {/* Zaraz po połączeniu: import faktur (okres albo cała historia) */}
                    <Link href="/integrations/ksef?import=1">
                      <Button size="sm">Importuj faktury z KSeF</Button>
                    </Link>
                    <Link href="/integrations/ksef">
                      <Button size="sm" variant="outline">
                        Zarządzaj integracją
                      </Button>
                    </Link>
                  </div>
                </div>
              </div>
            )}
          </div>
        </CardContent>
      </Card>

      {/* Połącz z KSeF – logowanie klienta i automatyczne utworzenie tokena firmy */}
      {configStatus !== 'connected' && (
        <Card className="border-primary/40">
          <CardContent className="p-6 space-y-3">
            <div className="flex items-start gap-3">
              <Shield className="h-6 w-6 text-primary shrink-0 mt-0.5" />
              <div>
                <h2 className="text-lg font-semibold">Najszybciej: połącz przez Profil Zaufany</h2>
                <p className="text-sm text-muted-foreground mt-1">
                  Podpisz plik logowania Profilem Zaufanym (albo podpisem kwalifikowanym, tokenem lub certyfikatem
                  KSeF), a aplikacja sama utworzy token KSeF tej firmy. MiSK nie dostaje w KSeF żadnych uprawnień.
                </p>
              </div>
            </div>
            <div className="grid gap-2 sm:grid-cols-2">
              <Button onClick={() => setConnectOpen(true)} disabled={!activeCompany.nip} className="w-full">
                <Link2 className="h-4 w-4 mr-2" />
                Połącz z KSeF
              </Button>
              <Button
                onClick={handleSendInstruction}
                disabled={isLoading || !activeCompany.nip}
                variant="outline"
                className="w-full"
              >
                {isLoading ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <Copy className="h-4 w-4 mr-2" />}
                Wyślij link klientowi
              </Button>
            </div>
            {clientLink && (
              <div className="p-3 rounded-lg border bg-muted text-xs break-all">
                <p className="text-muted-foreground mb-1">
                  Link dla klienta (ważny 24 godziny). Klient otwiera go bez logowania i łączy firmę z KSeF Profilem
                  Zaufanym:
                </p>
                <p className="font-mono">{clientLink}</p>
              </div>
            )}
            {!activeCompany.nip && (
              <p className="text-xs text-red-600">Uzupełnij NIP firmy, żeby połączyć ją z KSeF.</p>
            )}
          </CardContent>
        </Card>
      )}
      {/* Kto ma jakie uprawnienia w KSeF i w MiSK (właściciel / administrator) */}
      <KsefPermissionsCard companyId={activeCompany.id} companyName={activeCompany.name} nip={activeCompany.nip} />

      <KsefConnectDialog
        open={connectOpen}
        onOpenChange={setConnectOpen}
        companyId={activeCompany.id}
        companyName={activeCompany.name}
        nip={activeCompany.nip || ''}
        onConnected={r => {
          if (r.connected) toast.success('Firma połączona z KSeF')
          fetchIntegrationStatus()
        }}
      />

      {/* Steps */}
      <div className="grid gap-4">
        {/* Krok 1: Dane firmy */}
        <Card>
          <CardContent className="p-6">
            <div className="flex items-start justify-between mb-4">
              <div>
                <p className="text-sm font-semibold text-muted-foreground">KROK 1</p>
                <h2 className="text-lg font-semibold mt-1">Dane firmy klienta</h2>
              </div>
              <Badge>Bieżący</Badge>
            </div>
            <div className="space-y-3 mt-4">
              <div className="p-3 rounded-lg bg-muted">
                <p className="text-xs text-muted-foreground mb-1">Nazwa firmy</p>
                <p className="font-medium">{activeCompany.name}</p>
              </div>
              <div className="p-3 rounded-lg bg-muted">
                <p className="text-xs text-muted-foreground mb-1">NIP</p>
                <p className="font-medium font-mono">{activeCompany.nip || 'Nie podano'}</p>
              </div>
              <div className="p-3 rounded-lg bg-muted">
                <p className="text-xs text-muted-foreground mb-1">Status połączenia KSeF</p>
                <p className="font-medium">{statusConfig.label}</p>
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Krok 2: Token firmy bez Profilu Zaufanego */}
        <Card>
          <CardContent className="p-6">
            <p className="text-sm font-semibold text-muted-foreground mb-4">KROK 2</p>
            <h2 className="text-lg font-semibold mb-1">Albo: token KSeF wygenerowany samodzielnie</h2>
            <p className="text-sm text-muted-foreground mb-4">
              Gdy firma woli sama wygenerować token w portalu KSeF zamiast „Połącz z KSeF”.
            </p>
            <ol className="space-y-2 list-decimal list-inside text-sm">
              <li>W Aplikacji Podatnika KSeF wybierz NIP firmy i wejdź w „Tokeny → Generuj token”.</li>
              <li>Zaznacz uprawnienia: przeglądanie faktur i wystawianie faktur.</li>
              <li>Skopiuj token i wklej go w Integracje → KSeF → „Kto ma jaki dostęp do KSeF” → „Wklej token KSeF”.</li>
            </ol>
          </CardContent>
        </Card>

        {/* Krok 3: Zakres dostępu */}
        <Card>
          <CardContent className="p-6">
            <p className="text-sm font-semibold text-muted-foreground mb-4">KROK 3</p>
            <h2 className="text-lg font-semibold mb-1">Zakres pobierania</h2>
            <p className="text-sm text-muted-foreground mb-4">Wybierz, które faktury pobierać z KSeF i od kiedy.</p>
            <div className="space-y-3">
              <p className="text-sm font-medium">Typy faktur</p>
              {KSEF_SUBJECTS.map(x => (
                <label key={x} className="flex items-start gap-3 p-3 rounded-lg border cursor-pointer">
                  <input
                    type="checkbox"
                    checked={subjects.includes(x)}
                    onChange={() => toggleSubject(x)}
                    className="mt-1"
                  />
                  <div className="flex-1">
                    <p className="font-medium">
                      {x === 'Subject1' ? 'Sprzedażowe' : x === 'Subject2' ? 'Zakupowe' : KSEF_SUBJECT_LABEL[x]}
                    </p>
                    <p className="text-sm text-muted-foreground">{SUBJECT_HINT[x]}</p>
                  </div>
                </label>
              ))}
              <p className="text-sm font-medium pt-2">Data startu pobierania</p>
              <div className="grid gap-2 sm:grid-cols-3">
                {(
                  [
                    ['all', 'Wszystkie (od 1.02.2026)'],
                    ['month', 'Od początku miesiąca'],
                    ['date', 'Od wskazanej daty'],
                  ] as const
                ).map(([v, label]) => (
                  <label
                    key={v}
                    className={`flex items-center gap-2 p-3 rounded-lg border cursor-pointer ${startMode === v ? 'border-primary bg-primary/5' : ''}`}
                  >
                    <input type="radio" name="ksef-start" checked={startMode === v} onChange={() => setStartMode(v)} />
                    <span className="text-sm">{label}</span>
                  </label>
                ))}
              </div>
              {startMode === 'date' && (
                <input
                  type="date"
                  value={startDate}
                  min={KSEF_FIRST_DAY}
                  max={todayIso()}
                  onChange={e => setStartDate(e.target.value)}
                  className="h-9 rounded-md border bg-background px-3 text-sm"
                />
              )}
              <p className="text-xs text-muted-foreground">
                Starszych faktur aplikacja nie pobierze sama. Można je pobrać później ręcznie w Fakturach (pobieranie za
                wybrany okres).
              </p>
              <Button onClick={handleSaveSyncSettings} disabled={savingSettings || !integration} className="w-full">
                {savingSettings ? (
                  <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                ) : (
                  <CheckCircle2 className="h-4 w-4 mr-2" />
                )}
                {configStatus === 'connected' ? 'Zapisz i pobierz faktury' : 'Zapisz ustawienia'}
              </Button>
              {!integration && (
                <p className="text-xs text-muted-foreground">Ustawienia zapiszesz po podłączeniu firmy do KSeF.</p>
              )}
              <div
                className={`flex items-start gap-3 p-3 rounded-lg border ${
                  sendMissing === false
                    ? 'border-green-300 bg-green-50 dark:bg-green-950/20'
                    : sendMissing
                      ? 'border-amber-300 bg-amber-50 dark:bg-amber-950/20'
                      : ''
                }`}
              >
                {sendMissing === false ? (
                  <CheckCircle2 className="h-5 w-5 mt-0.5 shrink-0 text-green-700 dark:text-green-400" />
                ) : (
                  <AlertTriangle className="h-5 w-5 mt-0.5 shrink-0 text-amber-700 dark:text-amber-400" />
                )}
                <div className="flex-1 space-y-2">
                  <p className="font-medium">
                    Wysyłanie faktur do KSeF:{' '}
                    {sendMissing === false ? 'działa' : sendMissing ? 'brak uprawnienia' : 'sprawdzam…'}
                  </p>
                  <p className="text-sm text-muted-foreground">
                    {sendMissing
                      ? sendMissingText
                      : 'Fakturę wystawioną w aplikacji wysyłasz w Faktury → Sprzedaż: zaznacz faktury i kliknij „Wyślij do KSeF” (albo „Wyślij do KSeF” na karcie faktury). Numer KSeF i UPO pojawią się na fakturze.'}
                  </p>
                  {sendMissing === false && (
                    <Button asChild size="sm" variant="outline">
                      <Link href="/invoices">Przejdź do faktur sprzedaży</Link>
                    </Button>
                  )}
                </div>
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Krok 4: Instrukcja */}
        <Card>
          <CardContent className="p-6">
            <p className="text-sm font-semibold text-muted-foreground mb-4">KROK 4</p>
            <h2 className="text-lg font-semibold mb-4">Instrukcja dla klienta</h2>
            <div className="p-4 rounded-lg bg-amber-50 border border-amber-200 space-y-3 text-sm">
              <p className="font-semibold text-amber-950">Poproś klienta, aby:</p>
              <ol className="space-y-2 list-decimal list-inside text-amber-900">
                <li>
                  Otworzył link z „Wyślij link klientowi” i połączył firmę Profilem Zaufanym (albo wkleił token KSeF
                  firmy).
                </li>
                <li>
                  Jeśli kiedyś nadał w KSeF uprawnienie osobie {KSEF_GRANT_TARGET.name} (stary sposób MiSK), może je
                  usunąć: „Uprawnienia → Zarządzaj uprawnieniami” → „Odbierz uprawnienia”. „Połącz z KSeF” usuwa je sam.
                </li>
              </ol>
            </div>
          </CardContent>
        </Card>

        {/* Krok 5: Status */}
        <Card>
          <CardContent className="p-6">
            <p className="text-sm font-semibold text-muted-foreground mb-4">KROK 5</p>
            <h2 className="text-lg font-semibold mb-4">Status procesu</h2>
            <div className="space-y-3">
              {configStatus === 'not_started' && (
                <Button onClick={handleSendInstruction} disabled={isLoading} className="w-full">
                  {isLoading ? (
                    <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                  ) : (
                    <FileText className="h-4 w-4 mr-2" />
                  )}
                  Wyślij link klientowi
                </Button>
              )}

              {configStatus === 'instruction_sent' && (
                <Button onClick={handleApprovalConfirmed} variant="outline" className="w-full">
                  <CheckCircle2 className="h-4 w-4 mr-2" />
                  Oznacz: Czekamy na uprawnienia
                </Button>
              )}

              {configStatus === 'waiting_approval' && (
                <Button onClick={handleTestConnection} disabled={isLoading} className="w-full">
                  {isLoading ? (
                    <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                  ) : (
                    <RefreshCw className="h-4 w-4 mr-2" />
                  )}
                  Testuj połączenie z KSeF
                </Button>
              )}

              {configStatus === 'approved' && (
                <Button onClick={handleTestConnection} disabled={isLoading} className="w-full">
                  {isLoading ? (
                    <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                  ) : (
                    <RefreshCw className="h-4 w-4 mr-2" />
                  )}
                  Testuj połączenie z KSeF
                </Button>
              )}

              {configStatus === 'connected' && (
                <div className="space-y-2">
                  <Button disabled className="w-full bg-green-700 hover:bg-green-800">
                    <CheckCircle2 className="h-4 w-4 mr-2" />
                    Połączenie aktywne
                  </Button>
                  <Button onClick={handleTestConnection} disabled={isLoading} variant="outline" className="w-full">
                    {isLoading ? (
                      <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                    ) : (
                      <RefreshCw className="h-4 w-4 mr-2" />
                    )}
                    Weryfikuj uprawnienia
                  </Button>
                </div>
              )}

              {configStatus === 'error' && (
                <Button onClick={handleTestConnection} disabled={isLoading} variant="destructive" className="w-full">
                  {isLoading ? (
                    <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                  ) : (
                    <AlertTriangle className="h-4 w-4 mr-2" />
                  )}
                  Spróbuj ponownie
                </Button>
              )}

              {configStatus === 'waiting_approval' && integration?.connection_status === 'connected' && (
                <div className="space-y-3">
                  <Alert variant="destructive">
                    <AlertTriangle className="h-4 w-4" />
                    <AlertDescription>
                      Logowanie do KSeF działa, ale token nie ma uprawnień do faktur. Połącz firmę jeszcze raz przez
                      „Połącz z KSeF”.
                    </AlertDescription>
                  </Alert>
                  <Button onClick={handleTestConnection} disabled={isLoading} variant="outline" className="w-full">
                    {isLoading ? (
                      <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                    ) : (
                      <RefreshCw className="h-4 w-4 mr-2" />
                    )}
                    Sprawdź ponownie uprawnienia
                  </Button>
                </div>
              )}

              {configStatus === 'connected' && (
                <Link href="/invoices">
                  <Button variant="outline" className="w-full">
                    <Download className="h-4 w-4 mr-2" />
                    Pobierz faktury z KSeF
                  </Button>
                </Link>
              )}
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Info */}
      <Alert>
        <Shield className="h-4 w-4" />
        <AlertDescription>
          Klient sam loguje się do KSeF (Profil Zaufany, podpis, token albo certyfikat). Nie zapisujemy jego podpisu ani
          certyfikatu – zapisujemy tylko zaszyfrowany token KSeF firmy, którym pobieramy i wysyłamy jej faktury.
        </AlertDescription>
      </Alert>
    </div>
  )
}

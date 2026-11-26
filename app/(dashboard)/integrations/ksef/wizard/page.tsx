'use client'

import { KSEF_GRANT_TARGET } from '@/lib/ksef/grant-target'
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

type ConnectionStatus = 'not_connected' | 'connected' | 'auth_error' | 'no_permission' | 'test_mode'
type ConfigurationStep = 'company' | 'office' | 'scope' | 'instruction' | 'status'
type ConfigStatus = 'not_started' | 'instruction_sent' | 'waiting_approval' | 'approved' | 'connected' | 'error'

const ACCOUNTING_FIRM = KSEF_GRANT_TARGET

const CONFIG_STATUS_CONFIG: Record<ConfigStatus, { label: string; color: string; icon: typeof CheckCircle2 }> = {
  not_started: { label: 'Nie rozpoczęto', color: 'bg-gray-100 text-gray-700', icon: Clock },
  instruction_sent: { label: 'Instrukcja wysłana', color: 'bg-blue-100 text-blue-700', icon: FileText },
  waiting_approval: { label: 'Czekamy na uprawnienia', color: 'bg-amber-100 text-amber-700', icon: AlertTriangle },
  approved: { label: 'Uprawnienia nadane', color: 'bg-green-100 text-green-700', icon: CheckCircle2 },
  connected: { label: 'Połączenie OK', color: 'bg-green-500/10 text-green-600', icon: CheckCircle2 },
  error: { label: 'Błąd połączenia', color: 'bg-red-100 text-red-700', icon: XCircle },
}

export default function KsefConfigWizardPage() {
  const { activeCompany } = useApp()
  const [currentStep, setCurrentStep] = useState<ConfigurationStep>('company')
  const [configStatus, setConfigStatus] = useState<ConfigStatus>('not_started')
  const [receiveInvoices, setReceiveInvoices] = useState(true)
  const [sendInvoices, setSendInvoices] = useState(false)
  const [isLoading, setIsLoading] = useState(false)
  const [integration, setIntegration] = useState<any>(null)

  useEffect(() => {
    if (activeCompany?.id) {
      fetchIntegrationStatus()
    }
  }, [activeCompany?.id])

  const fetchIntegrationStatus = async () => {
    if (!activeCompany?.id) return
    try {
      const response = await fetch(`/api/integrations/ksef?company_id=${activeCompany.id}`)
      if (response.ok) {
        const data = await response.json()
        setIntegration(data.integration)
        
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
            console.log('[v0] KSeF: Connected but no permissions detected')
          }
        } else if (data.integration?.enabled) {
          setConfigStatus('approved')
        }
      }
    } catch (error) {
      console.error('Error fetching integration:', error)
    }
  }

  const handleCopyFirmData = () => {
    const text = `Uprawnienia osobie w KSeF\n${ACCOUNTING_FIRM.name}\nPESEL: ${ACCOUNTING_FIRM.pesel}`
    if (navigator.clipboard && window.isSecureContext) {
      navigator.clipboard.writeText(text)
        .then(() => toast.success('Dane biura skopiowane'))
        .catch(() => copyFallback(text))
    } else {
      copyFallback(text)
    }
  }

  const copyFallback = (text: string) => {
    try {
      const textarea = document.createElement('textarea')
      textarea.value = text
      textarea.style.position = 'fixed'
      textarea.style.opacity = '0'
      document.body.appendChild(textarea)
      textarea.select()
      document.execCommand('copy')
      document.body.removeChild(textarea)
      toast.success('Dane biura skopiowane')
    } catch {
      toast.error('Nie można skopiować danych')
    }
  }

  const handleSendInstruction = async () => {
    setIsLoading(true)
    try {
      // Symulacja wysłania instrukcji
      await new Promise(resolve => setTimeout(resolve, 1000))
      setConfigStatus('instruction_sent')
      toast.success('Instrukcja została wysłana do klienta')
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
          toast.warning('Połączenie działa, ale brak uprawnień. Klient musi nadać dostęp w KSeF.')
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
        <p className="text-muted-foreground mt-2">Krok po kroku nadaj dostęp do KSeF dla biura rachunkowego</p>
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
                  <Link href="/integrations/ksef">
                    <Button size="sm" variant="outline">Zarządzaj integracją</Button>
                  </Link>
                </div>
              </div>
            )}
          </div>
        </CardContent>
      </Card>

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

        {/* Krok 2: Dane biura */}
        <Card>
          <CardContent className="p-6">
            <p className="text-sm font-semibold text-muted-foreground mb-4">KROK 2</p>
            <h2 className="text-lg font-semibold mb-4">Dane biura do nadania uprawnień</h2>
            <div className="space-y-3">
              <div className="p-4 rounded-lg border-2 border-blue-200 bg-blue-50">
                <p className="text-sm text-blue-900 mb-2">Przekaż poniższe dane do swojego klienta:</p>
                <div className="space-y-2">
                  <p className="font-medium text-blue-950">{ACCOUNTING_FIRM.name}</p>
                  <p className="font-mono text-blue-950">PESEL: {ACCOUNTING_FIRM.pesel}</p>
                </div>
              </div>
              <Button onClick={handleCopyFirmData} variant="outline" className="w-full">
                <Copy className="h-4 w-4 mr-2" />
                Skopiuj dane biura
              </Button>
            </div>
          </CardContent>
        </Card>

        {/* Krok 3: Zakres dostępu */}
        <Card>
          <CardContent className="p-6">
            <p className="text-sm font-semibold text-muted-foreground mb-4">KROK 3</p>
            <h2 className="text-lg font-semibold mb-4">Zakres dostępu</h2>
            <div className="space-y-3">
              <div className="flex items-start gap-3 p-3 rounded-lg border">
                <input type="checkbox" checked={receiveInvoices} readOnly className="mt-1" />
                <div className="flex-1">
                  <p className="font-medium">Pobieranie faktur z KSeF</p>
                  <p className="text-sm text-muted-foreground">Automatyczne pobieranie faktur kosztowych</p>
                </div>
                {receiveInvoices && <CheckCircle2 className="h-5 w-5 text-green-600" />}
              </div>
              <div className="flex items-start gap-3 p-3 rounded-lg border opacity-50">
                <input type="checkbox" checked={sendInvoices} readOnly disabled className="mt-1" />
                <div className="flex-1">
                  <p className="font-medium">Wysyłanie faktur do KSeF</p>
                  <p className="text-sm text-muted-foreground">Dostępne wkrótce</p>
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
              <p className="font-semibold text-amber-950">Poproś klienta aby:</p>
              <ol className="space-y-2 list-decimal list-inside text-amber-900">
                <li>Zalogował się do Aplikacji Podatnika KSeF 2.0</li>
                <li>Wybrał właściwą firmę/NIP</li>
                <li>Wszedł w „Uprawnienia → Nadaj uprawnienie” i wybrał <strong>„Osobie fizycznej do pracy w KSeF”</strong>, identyfikator: <strong>PESEL</strong></li>
                <li>Nadał dostęp dla:
                  <div className="ml-4 mt-1 p-2 bg-white rounded border border-amber-200">
                    <p className="font-mono text-amber-950">{ACCOUNTING_FIRM.name}</p>
                    <p className="font-mono text-amber-950">PESEL: {ACCOUNTING_FIRM.pesel}</p>
                  </div>
                </li>
                <li>W „Zakres uprawnień” zaznaczył: wystawiania faktur i przeglądania faktur</li>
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
                  {isLoading ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <FileText className="h-4 w-4 mr-2" />}
                  Wyślij instrukcję klientowi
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
                  {isLoading ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <RefreshCw className="h-4 w-4 mr-2" />}
                  Testuj połączenie z KSeF
                </Button>
              )}
              
              {configStatus === 'approved' && (
                <Button onClick={handleTestConnection} disabled={isLoading} className="w-full">
                  {isLoading ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <RefreshCw className="h-4 w-4 mr-2" />}
                  Testuj połączenie z KSeF
                </Button>
              )}
              
              {configStatus === 'connected' && (
                <div className="space-y-2">
                  <Button disabled className="w-full bg-green-600 hover:bg-green-600">
                    <CheckCircle2 className="h-4 w-4 mr-2" />
                    Połączenie aktywne
                  </Button>
                  <Button onClick={handleTestConnection} disabled={isLoading} variant="outline" className="w-full">
                    {isLoading ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <RefreshCw className="h-4 w-4 mr-2" />}
                    Weryfikuj uprawnienia
                  </Button>
                </div>
              )}
              
              {configStatus === 'error' && (
                <Button onClick={handleTestConnection} disabled={isLoading} variant="destructive" className="w-full">
                  {isLoading ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <AlertTriangle className="h-4 w-4 mr-2" />}
                  Spróbuj ponownie
                </Button>
              )}
              
              {configStatus === 'waiting_approval' && integration?.connection_status === 'connected' && (
                <div className="space-y-3">
                  <Alert variant="destructive">
                    <AlertTriangle className="h-4 w-4" />
                    <AlertDescription>
                      Połączenie z KSeF działa, ale firma nie ma żadnych uprawnień. Klient musi nadać uprawnienia w portalu KSeF.
                    </AlertDescription>
                  </Alert>
                  <Button onClick={handleTestConnection} disabled={isLoading} variant="outline" className="w-full">
                    {isLoading ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <RefreshCw className="h-4 w-4 mr-2" />}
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
              
              <Button onClick={handleCopyFirmData} variant="ghost" className="w-full">
                <Copy className="h-4 w-4 mr-2" />
                Skopiuj dane biura
              </Button>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Info */}
      <Alert>
        <Shield className="h-4 w-4" />
        <AlertDescription>
          Klient musi sam się uwierzytelnić w KSeF. System przygotowuje dane, instrukcję i monitoruje status procesu.
        </AlertDescription>
      </Alert>
    </div>
  )
}

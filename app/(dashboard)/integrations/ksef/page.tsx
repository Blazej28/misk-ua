'use client'

import { useState, useEffect } from 'react'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Checkbox } from '@/components/ui/checkbox'
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group'
import { Label } from '@/components/ui/label'
import { Tooltip, TooltipTrigger, TooltipContent } from '@/components/ui/tooltip'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog'
import { 
  ArrowLeft, 
  CheckCircle2, 
  XCircle, 
  AlertTriangle, 
  Clock,
  Shield,
  FileText,
  RefreshCw,
  Save,
  Key,
  Info,
  ExternalLink,
  Loader2,
  FileKey,
  Users,
  HelpCircle,
  Download,
  Calendar,
} from 'lucide-react'
import Link from 'next/link'
import { useApp } from '@/lib/context'
import { toast } from 'sonner'

type ConnectionStatus = 'not_connected' | 'connected' | 'auth_error' | 'no_permission' | 'test_mode'
type AuthMethod = 'token' | 'certificate' | 'accountant_authorization'

interface KSeFIntegration {
  id: string
  company_id: string
  nip: string
  enabled: boolean
  environment: 'test' | 'production'
  auth_method: AuthMethod
  can_receive_invoices: boolean
  can_send_invoices: boolean
  connection_status: ConnectionStatus
  last_verified_at: string | null
  last_sync_at: string | null
  last_error: string | null
  created_at: string
  updated_at: string
}

const STATUS_CONFIG: Record<ConnectionStatus, { label: string; color: string; icon: typeof CheckCircle2; description: string }> = {
  not_connected: {
    label: 'Niepolaczono',
    color: 'bg-muted text-muted-foreground',
    icon: Clock,
    description: 'Integracja nie zostala jeszcze skonfigurowana',
  },
  connected: {
    label: 'Polaczono',
    color: 'bg-green-500/10 text-green-600 border-green-500/20',
    icon: CheckCircle2,
    description: 'Integracja aktywna, autoryzacja poprawna',
  },
  auth_error: {
    label: 'Blad autoryzacji',
    color: 'bg-red-500/10 text-red-600 border-red-500/20',
    icon: XCircle,
    description: 'Nieprawidlowy token lub certyfikat',
  },
  no_permission: {
    label: 'Brak uprawnien',
    color: 'bg-amber-500/10 text-amber-600 border-amber-500/20',
    icon: AlertTriangle,
    description: 'Brak uprawnien do pobierania faktur dla tego NIP',
  },
  test_mode: {
    label: 'Tryb testowy',
    color: 'bg-blue-500/10 text-blue-600 border-blue-500/20',
    icon: Shield,
    description: 'Polaczenie w srodowisku testowym KSeF',
  },
}

export default function KsefIntegrationPage() {
  const { activeCompany } = useApp()
  
  const [integration, setIntegration] = useState<KSeFIntegration | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [isSaving, setIsSaving] = useState(false)
  const [isTesting, setIsTesting] = useState(false)
  
  // Form state
  const [authMethod, setAuthMethod] = useState<AuthMethod>('token')
  const [token, setToken] = useState('')
  const [canReceiveInvoices, setCanReceiveInvoices] = useState(true)
  const [canSendInvoices, setCanSendInvoices] = useState(false)
  
  // Sync modal state
  const [isSyncModalOpen, setIsSyncModalOpen] = useState(false)
  const [syncDateFrom, setSyncDateFrom] = useState('')
  const [syncDateTo, setSyncDateTo] = useState('')
  const [syncDirection, setSyncDirection] = useState<'incoming' | 'outgoing' | 'both'>('incoming')
  const [isSyncing, setIsSyncing] = useState(false)
  const [syncResult, setSyncResult] = useState<{
    success: boolean
    invoicesFetched: number
    documentsSaved: number
    duplicatesSkipped: number
    errors: string[]
    message?: string
  } | null>(null)
  // Fetch existing integration
  useEffect(() => {
    async function fetchIntegration() {
      if (!activeCompany) return
      
      setIsLoading(true)
      try {
        const response = await fetch(`/api/integrations/ksef?company_id=${activeCompany.id}`)
        const data = await response.json()
        
        if (data.integration) {
          setIntegration(data.integration)
          setAuthMethod(data.integration.auth_method)
          setCanReceiveInvoices(data.integration.can_receive_invoices)
          setCanSendInvoices(data.integration.can_send_invoices)
        }
      } catch (error) {
        console.error('Error fetching integration:', error)
      } finally {
        setIsLoading(false)
      }
    }
    
    fetchIntegration()
  }, [activeCompany])
  
  const handleSave = async () => {
    if (!activeCompany) {
      toast.error('Brak aktywnej firmy')
      return
    }

    const companyNip = activeCompany.nip
    if (!companyNip || companyNip.trim() === '') {
      toast.error('Firma nie ma uzupełnionego NIP. Uzupełnij NIP firmy w ustawieniach przed konfiguracją KSeF.')
      return
    }

    if (!token && !integration) {
      toast.error('Wpisz token KSeF przed zapisem')
      return
    }

    setIsSaving(true)
    try {
      const payload = {
        company_id: activeCompany.id,
        nip: companyNip,
        environment: 'production',
        auth_method: authMethod,
        token: token || undefined,
        can_receive_invoices: canReceiveInvoices,
        can_send_invoices: canSendInvoices,
      }

      const response = await fetch('/api/integrations/ksef', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })

      const data = await response.json()

      console.log('[KSeF Save] Response status:', response.status)
      console.log('[KSeF Save] Response data:', data)
      console.log('[KSeF Save] Integration from response:', data.integration)
      console.log('[KSeF Save] Has encrypted_token:', !!data.integration?.encrypted_token)

      if (response.ok) {
        setIntegration(data.integration)
        setToken('')
        
        if (data.tokenSaved) {
          toast.success('Token zaszyfrowany i zapisany pomyślnie')
        } else if (token) {
          toast.warning('Integracja zapisana, ale token nie został zmieniony')
        } else {
          toast.success('Integracja KSeF zaktualizowana pomyślnie')
        }
        
        console.log('[KSeF Save] Success - tokenSaved:', data.tokenSaved)
      } else {
        const errorMsg = data.error || `Błąd serwera (${response.status})`
        toast.error(`Błąd zapisu: ${errorMsg}`)
        console.error('[KSeF Save] Server error:', response.status, data)
      }
    } catch (error) {
      console.error('[KSeF Save] Network error:', error)
      toast.error('Błąd sieci — sprawdź połączenie i spróbuj ponownie')
    } finally {
      setIsSaving(false)
    }
  }
  
  const handleTestConnection = async () => {
    if (!activeCompany) return
    
    setIsTesting(true)
    try {
      const response = await fetch('/api/integrations/ksef', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          company_id: activeCompany.id,
          action: 'test_connection',
        }),
      })
      
      const data = await response.json()
      
      if (data.success) {
        toast.success(data.message)
        const refreshResponse = await fetch(`/api/integrations/ksef?company_id=${activeCompany.id}`)
        const refreshData = await refreshResponse.json()
        if (refreshData.integration) {
          setIntegration(refreshData.integration)
        }
      } else {
        toast.error(data.message || data.error)
      }
    } catch (error) {
      console.error('Error testing connection:', error)
      toast.error('Blad testu polaczenia')
    } finally {
      setIsTesting(false)
    }
  }
  
  const handleSync = async () => {
    if (!activeCompany) {
      toast.error('Brak aktywnej firmy')
      return
    }
    
    if (!syncDateFrom || !syncDateTo) {
      toast.error('Podaj zakres dat')
      return
    }
    
    if (new Date(syncDateFrom) > new Date(syncDateTo)) {
      toast.error('Data "od" nie może być większa niż data "do"')
      return
    }
    
    setIsSyncing(true)
    setSyncResult(null)
    
    try {
      const response = await fetch('/api/integrations/ksef/sync-invoices', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          company_id: activeCompany.id,
          date_from: syncDateFrom,
          date_to: syncDateTo,
          direction: syncDirection,
        }),
      })
      
      const data = await response.json()
      setSyncResult(data)
      
      if (response.ok && data.success) {
        toast.success(`Pobrano ${data.invoicesFetched} faktur, zapisano ${data.documentsSaved} dokumentów`)
      } else if (!response.ok) {
        toast.error(data.error || 'Błąd synchronizacji')
      }
    } catch (error) {
      console.error('Error syncing invoices:', error)
      toast.error('Błąd komunikacji z serwerem')
      setSyncResult({
        success: false,
        invoicesFetched: 0,
        documentsSaved: 0,
        duplicatesSkipped: 0,
        errors: ['Błąd sieci - sprawdź połączenie'],
      })
    } finally {
      setIsSyncing(false)
    }
  }
  
  if (!activeCompany) {
    return (
      <div className="p-6">
        <Alert>
          <AlertTriangle className="h-4 w-4" />
          <AlertDescription>
            Wybierz firme aby skonfigurowac integracje KSeF
          </AlertDescription>
        </Alert>
      </div>
    )
  }
  
  const currentStatus = integration?.connection_status || 'not_connected'
  const statusConfig = STATUS_CONFIG[currentStatus]
  const StatusIcon = statusConfig.icon
  
  return (
    <div className="p-6 space-y-5 max-w-2xl">
      {/* Header */}
      <div className="flex items-center gap-3">
        <Link href="/integrations">
          <Button variant="ghost" size="icon" className="h-8 w-8">
            <ArrowLeft className="h-4 w-4" />
          </Button>
        </Link>
        <div>
          <h1 className="text-xl font-semibold">Integracja KSeF</h1>
          <p className="text-sm text-muted-foreground">{activeCompany.name}</p>
        </div>
      </div>

      {isLoading ? (
        <div className="flex items-center justify-center py-12">
          <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
        </div>
      ) : (
        <div className="space-y-5">
          {/* Hero Card - Status + Key Metrics */}
          <Card className="border-2 border-border">
            <CardContent className="p-6">
              <div className="flex items-start justify-between mb-5">
                <div className="p-3 rounded-xl bg-blue-50 border border-blue-100">
                  <FileText className="h-6 w-6 text-blue-600" />
                </div>
                <div className="flex items-center gap-2">
                  <Badge className={statusConfig.color}>
                    <StatusIcon className="h-3 w-3 mr-1" />
                    {statusConfig.label}
                  </Badge>
                  {(!integration || integration.connection_status === 'not_connected') && (
                    <Link href="/integrations/ksef/configure">
                      <Button size="sm" variant="outline">
                        Konfiguruj
                      </Button>
                    </Link>
                  )}
                </div>
              </div>
              <h2 className="text-lg font-semibold mb-1">Krajowy System e-Faktur</h2>
              <p className="text-sm text-muted-foreground mb-5">
                Automatyczne pobieranie faktur kosztowych przypisanych do NIP firmy
              </p>
              <div className="flex gap-6 pt-4 border-t text-sm flex-wrap">
                <div>
                  <p className="text-xs text-muted-foreground uppercase tracking-wide mb-0.5">NIP</p>
                  {activeCompany.nip ? (
                    <p className="font-mono font-medium text-green-600">✓ {activeCompany.nip}</p>
                  ) : (
                    <p className="font-mono font-medium text-red-600">✗ Brak NIP</p>
                  )}
                </div>
                <div>
                  <p className="text-xs text-muted-foreground uppercase tracking-wide mb-0.5">Token</p>
                  {integration?.encrypted_token ? (
                    <p className="font-medium text-green-600">✓ Zapisany</p>
                  ) : (
                    <p className="font-medium text-amber-600">○ Brak</p>
                  )}
                </div>
                {integration?.last_sync_at && (
                  <div>
                    <p className="text-xs text-muted-foreground uppercase tracking-wide mb-0.5">Ostatnia sync</p>
                    <p className="font-medium">{new Date(integration.last_sync_at).toLocaleDateString('pl-PL')}</p>
                  </div>
                )}
              </div>
              {integration?.last_error && (
                <div className="mt-4 p-3 rounded-lg bg-red-50 border border-red-200">
                  <p className="text-xs font-medium text-red-600 mb-0.5">Ostatni błąd</p>
                  <p className="text-xs text-red-700">{integration.last_error}</p>
                </div>
              )}
            </CardContent>
          </Card>

          {/* Authentication Method Card */}
          <Card>
            <CardContent className="p-6 space-y-4">
              <div className="flex items-center gap-3 mb-4">
                <div className="p-2 rounded-lg bg-blue-50 border border-blue-100">
                  <Key className="h-5 w-5 text-blue-600" />
                </div>
                <div>
                  <p className="font-medium text-sm">Metoda uwierzytelnienia</p>
                  <p className="text-xs text-muted-foreground">Wybierz sposób autoryzacji z KSeF</p>
                </div>
              </div>

              <RadioGroup value={authMethod} onValueChange={(v) => setAuthMethod(v as AuthMethod)}>
                <div className="space-y-4">
                  {/* Token KSeF Option */}
                  <div className="flex items-start gap-3">
                    <RadioGroupItem value="token" id="auth-token" className="mt-1" />
                    <div className="flex-1">
                      <div className="flex items-center gap-2 mb-2">
                        <Label htmlFor="auth-token" className="cursor-pointer">
                          <div className="flex items-center gap-2">
                            <Key className="h-4 w-4 text-muted-foreground" />
                            <span className="font-medium">Token KSeF</span>
                          </div>
                          <p className="text-xs text-muted-foreground mt-0.5">Token autoryzacyjny wygenerowany w Aplikacji Podatnika</p>
                        </Label>
                        <Tooltip>
                          <TooltipTrigger asChild>
                            <button className="p-1 hover:bg-gray-100 rounded transition-colors">
                              <HelpCircle className="h-4 w-4 text-gray-400 hover:text-gray-600" />
                            </button>
                          </TooltipTrigger>
                          <TooltipContent side="right" className="max-w-xs">
                            <div className="text-xs space-y-1">
                              <p className="font-semibold">Jak uzyskać token KSeF:</p>
                              <ol className="list-decimal list-inside space-y-1">
                                <li>Zaloguj się na podatki.gov.pl</li>
                                <li>Przejdź do Aplikacji Podatnika KSeF</li>
                                <li>Wygeneruj nowy token w sekcji "Zarządzanie tokenami"</li>
                                <li>Skopiuj token i wklej tutaj</li>
                              </ol>
                            </div>
                          </TooltipContent>
                        </Tooltip>
                      </div>
                      
                      {/* Token Input - appears only when Token is selected */}
                      {authMethod === 'token' && (
                        <div className="mt-3 ml-6 space-y-2 pb-3 border-l-2 border-blue-200 pl-4">
                          <Input
                            id="token"
                            type="password"
                            placeholder={integration?.encrypted_token ? '••••••••••••••••' : 'Wklej token autoryzacyjny KSeF'}
                            value={token}
                            onChange={(e) => setToken(e.target.value)}
                            className="font-mono text-sm"
                          />
                          <p className="text-xs text-muted-foreground">
                            {integration?.encrypted_token
                              ? 'Token jest zapisany. Wklej nowy aby go zaktualizować, lub pozostaw puste.'
                              : 'Token zostanie zaszyfrowany i bezpiecznie przechowany.'
                            }
                          </p>
                        </div>
                      )}
                    </div>
                  </div>
                  
                  {/* Certyfikat Option */}
                  <div className="flex items-start gap-3">
                    <RadioGroupItem value="certificate" id="auth-certificate" className="mt-1" />
                    <div className="flex-1">
                      <div className="flex items-center gap-2 mb-2">
                        <Label htmlFor="auth-certificate" className="cursor-pointer">
                          <div className="flex items-center gap-2">
                            <FileKey className="h-4 w-4 text-muted-foreground" />
                            <span className="font-medium">Certyfikat KSeF</span>
                          </div>
                          <p className="text-xs text-muted-foreground mt-0.5">Certyfikat kwalifikowany lub piecz elektroniczna</p>
                        </Label>
                        <Tooltip>
                          <TooltipTrigger asChild>
                            <button className="p-1 hover:bg-gray-100 rounded transition-colors">
                              <HelpCircle className="h-4 w-4 text-gray-400 hover:text-gray-600" />
                            </button>
                          </TooltipTrigger>
                          <TooltipContent side="right" className="max-w-xs">
                            <div className="text-xs space-y-1">
                              <p className="font-semibold">Jak użyć certyfikatu KSeF:</p>
                              <ol className="list-decimal list-inside space-y-1">
                                <li>Posiadaj ważny certyfikat kwalifikowany</li>
                                <li>Lub zainstaluj piecz elektroniczną</li>
                                <li>Wgraj certyfikat w tym oknie</li>
                                <li>Potwierdź autoryzację</li>
                              </ol>
                            </div>
                          </TooltipContent>
                        </Tooltip>
                      </div>
                      
                      {/* Certificate Input - appears only when Certificate is selected */}
                      {authMethod === 'certificate' && (
                        <div className="mt-3 ml-6 space-y-2 pb-3 border-l-2 border-blue-200 pl-4">
                          <p className="text-xs text-muted-foreground p-2 bg-blue-50 rounded">
                            Funkcja certyfikatu będzie dostępna wkrótce
                          </p>
                        </div>
                      )}
                    </div>
                  </div>
                  
                  {/* Uprawnienie Biura Option */}
                  <div className="flex items-start gap-3">
                    <RadioGroupItem value="accountant_authorization" id="auth-accountant" className="mt-1" />
                    <div className="flex-1">
                      <div className="flex items-center gap-2 mb-2">
                        <Label htmlFor="auth-accountant" className="cursor-pointer">
                          <div className="flex items-center gap-2">
                            <Users className="h-4 w-4 text-muted-foreground" />
                            <span className="font-medium">Uprawnienie biura rachunkowego</span>
                          </div>
                          <p className="text-xs text-muted-foreground mt-0.5">Autoryzacja na podstawie pełnomocnictwa</p>
                        </Label>
                        <Tooltip>
                          <TooltipTrigger asChild>
                            <button className="p-1 hover:bg-gray-100 rounded transition-colors">
                              <HelpCircle className="h-4 w-4 text-gray-400 hover:text-gray-600" />
                            </button>
                          </TooltipTrigger>
                          <TooltipContent side="right" className="max-w-xs">
                            <div className="text-xs space-y-1">
                              <p className="font-semibold">Jak uzyskać uprawnienie biura:</p>
                              <ol className="list-decimal list-inside space-y-1">
                                <li>Musisz być pracownikiem biura rachunkowego</li>
                                <li>Biuro musi mieć udzielone pełnomocnictwo od klienta</li>
                                <li>Udzielnie dostępu do integracji w ramach pełnomocnictwa</li>
                                <li>Potwierdź autoryzację za pomocą profilu zaufanego</li>
                              </ol>
                            </div>
                          </TooltipContent>
                        </Tooltip>
                      </div>
                      
                      {/* Accountant Authorization Input - appears only when selected */}
                      {authMethod === 'accountant_authorization' && (
                        <div className="mt-3 ml-6 space-y-2 pb-3 border-l-2 border-blue-200 pl-4">
                          <p className="text-xs text-muted-foreground p-2 bg-blue-50 rounded">
                            Funkcja uprawnienia biura będzie dostępna wkrótce
                          </p>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              </RadioGroup>
              
              {/* Validation Alert */}
              {(!activeCompany.nip || activeCompany.nip.trim() === '') && (
                <Alert className="border-red-200 bg-red-50 mt-4">
                  <AlertTriangle className="h-4 w-4 text-red-600" />
                  <AlertDescription className="text-red-800 text-sm">
                    Firma nie ma uzupełnionego NIP. <Link href="/companies" className="underline font-medium">Uzupełnij NIP firmy</Link> przed konfiguracją KSeF.
                  </AlertDescription>
                </Alert>
              )}
              
              {/* Action Buttons */}
              <div className="flex gap-2 pt-2 border-t">
                <Button onClick={handleSave} disabled={isSaving || authMethod !== 'token'} className="flex-1 sm:flex-none">
                  {isSaving ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <Save className="h-4 w-4 mr-2" />}
                  Zapisz token
                </Button>
                <Button
                  variant="outline"
                  onClick={handleTestConnection}
                  disabled={isTesting || (!integration?.encrypted_token && !token) || authMethod !== 'token'}
                >
                  {isTesting ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <RefreshCw className="h-4 w-4 mr-2" />}
                  Sprawdź połączenie
                </Button>
              </div>
            </CardContent>
          </Card>

          {/* Integration Scope Card */}
          <Card>
            <CardContent className="p-6 space-y-4">
              <div className="flex items-center gap-3 mb-4">
                <div className="p-2 rounded-lg bg-green-50 border border-green-100">
                  <FileText className="h-5 w-5 text-green-600" />
                </div>
                <div>
                  <p className="font-medium text-sm">Zakres integracji</p>
                  <p className="text-xs text-muted-foreground">Wybierz funkcje do aktywowania</p>
                </div>
              </div>

              <div className="space-y-3">
                <div className="flex items-center gap-3 p-3 rounded-lg border border-gray-200 hover:bg-gray-50 cursor-pointer">
                  <Checkbox 
                    id="receive-invoices" 
                    checked={canReceiveInvoices}
                    onCheckedChange={(checked) => setCanReceiveInvoices(checked as boolean)}
                  />
                  <Label htmlFor="receive-invoices" className="cursor-pointer flex-1">
                    <p className="font-medium text-sm">Pobieranie faktur zakupowych</p>
                    <p className="text-xs text-muted-foreground">Automatyczne pobieranie faktur kosztowych przypisanych do NIP</p>
                  </Label>
                </div>

                <div className="flex items-center gap-3 p-3 rounded-lg border border-gray-200 hover:bg-gray-50 cursor-pointer opacity-50">
                  <Checkbox 
                    id="send-invoices" 
                    checked={canSendInvoices}
                    onCheckedChange={(checked) => setCanSendInvoices(checked as boolean)}
                    disabled
                  />
                  <Label htmlFor="send-invoices" className="cursor-pointer flex-1">
                    <p className="font-medium text-sm">Wysyłanie faktur sprzedażowych</p>
                    <p className="text-xs text-muted-foreground">Dostępne wkrótce</p>
                  </Label>
                </div>
              </div>
              
              {/* Sync Button */}
              <div className="pt-4 border-t mt-4">
                <Button
                  onClick={() => setIsSyncModalOpen(true)}
                  disabled={!integration?.encrypted_token || integration.connection_status !== 'connected'}
                  className="w-full"
                >
                  <Download className="h-4 w-4 mr-2" />
                  Pobierz faktury z KSeF
                </Button>
              </div>
            </CardContent>
          </Card>

          {/* Sync Modal */}
          <Dialog open={isSyncModalOpen} onOpenChange={setIsSyncModalOpen}>
            <DialogContent className="max-w-md">
              <DialogHeader>
                <DialogTitle>Pobierz faktury z KSeF</DialogTitle>
                <DialogDescription>Wybierz zakres dat i kierunek synchronizacji</DialogDescription>
              </DialogHeader>
              
              <div className="space-y-4">
                {/* Company Info */}
                <div className="p-3 rounded-lg bg-muted">
                  <p className="text-xs text-muted-foreground mb-1">Firma</p>
                  <p className="font-medium text-sm">{activeCompany?.name}</p>
                  <p className="text-xs text-muted-foreground">NIP: {activeCompany?.nip}</p>
                </div>
                
                {/* Date From */}
                <div>
                  <Label htmlFor="date-from" className="text-sm mb-1">Od daty</Label>
                  <Input
                    id="date-from"
                    type="date"
                    value={syncDateFrom}
                    onChange={(e) => setSyncDateFrom(e.target.value)}
                  />
                </div>
                
                {/* Date To */}
                <div>
                  <Label htmlFor="date-to" className="text-sm mb-1">Do daty</Label>
                  <Input
                    id="date-to"
                    type="date"
                    value={syncDateTo}
                    onChange={(e) => setSyncDateTo(e.target.value)}
                  />
                </div>
                
                {/* Direction */}
                <div>
                  <Label className="text-sm mb-2">Kierunek</Label>
                  <RadioGroup value={syncDirection} onValueChange={(v) => setSyncDirection(v as 'incoming' | 'outgoing' | 'both')}>
                    <div className="flex items-center gap-2">
                      <RadioGroupItem value="incoming" id="dir-incoming" />
                      <Label htmlFor="dir-incoming" className="cursor-pointer text-sm">Przychodzące (zakupowe)</Label>
                    </div>
                    <div className="flex items-center gap-2">
                      <RadioGroupItem value="outgoing" id="dir-outgoing" />
                      <Label htmlFor="dir-outgoing" className="cursor-pointer text-sm">Wychodzące (sprzedażowe)</Label>
                    </div>
                    <div className="flex items-center gap-2">
                      <RadioGroupItem value="both" id="dir-both" />
                      <Label htmlFor="dir-both" className="cursor-pointer text-sm">Oba kierunki</Label>
                    </div>
                  </RadioGroup>
                </div>
                
                {/* Sync Results */}
                {syncResult && (
                  <div className={`p-3 rounded-lg space-y-2 ${syncResult.success ? 'bg-green-50 border border-green-200' : 'bg-red-50 border border-red-200'}`}>
                    {syncResult.success ? (
                      <>
                        <div className="flex gap-2 text-green-700">
                          <CheckCircle2 className="h-5 w-5 flex-shrink-0 mt-0.5" />
                          <div>
                            <p className="font-medium text-sm">Synchronizacja udana</p>
                            <p className="text-xs mt-1">Pobrano: {syncResult.invoicesFetched} faktur</p>
                            <p className="text-xs">Zapisano: {syncResult.documentsSaved} dokumentów</p>
                            {syncResult.duplicatesSkipped > 0 && (
                              <p className="text-xs">Pominięto duplikaty: {syncResult.duplicatesSkipped}</p>
                            )}
                          </div>
                        </div>
                        <Link href="/invoices?source=ksef" className="inline-block">
                          <Button variant="outline" size="sm" className="w-full text-blue-600">
                            <ExternalLink className="h-3 w-3 mr-1" />
                            Zobacz dokumenty z KSeF
                          </Button>
                        </Link>
                      </>
                    ) : (
                      <>
                        <div className="flex gap-2 text-red-700">
                          <XCircle className="h-5 w-5 flex-shrink-0 mt-0.5" />
                          <div>
                            <p className="font-medium text-sm">{syncResult.message || 'Błąd synchronizacji'}</p>
                            {syncResult.errors && syncResult.errors.length > 0 && (
                              <ul className="text-xs mt-1 space-y-1">
                                {syncResult.errors.map((err, i) => (
                                  <li key={i}>• {err}</li>
                                ))}
                              </ul>
                            )}
                          </div>
                        </div>
                      </>
                    )}
                  </div>
                )}
                
                {/* Buttons */}
                <div className="flex gap-2 pt-2">
                  <Button
                    onClick={handleSync}
                    disabled={isSyncing || !syncDateFrom || !syncDateTo}
                    className="flex-1"
                  >
                    {isSyncing ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <Download className="h-4 w-4 mr-2" />}
                    {isSyncing ? 'Pobieranie...' : 'Pobierz'}
                  </Button>
                  <Button
                    onClick={() => {
                      setIsSyncModalOpen(false)
                      setSyncResult(null)
                    }}
                    variant="outline"
                    disabled={isSyncing}
                    className="flex-1"
                  >
                    Zamknij
                  </Button>
                </div>
              </div>
            </DialogContent>
          </Dialog>

          {/* Instructions Card */}
          <Card>
            <CardContent className="p-6">
              <p className="text-xs font-medium text-muted-foreground uppercase tracking-wider mb-4">Jak uzyskać token?</p>
              
              <Button
                variant="outline"
                className="w-full mb-5 text-blue-600 border-blue-200 bg-blue-50 hover:bg-blue-100"
                onClick={() => window.open('https://ksef.podatki.gov.pl/aplikacja-podatnika-ksef-20/', '_blank')}
              >
                <ExternalLink className="h-4 w-4 mr-2" />
                Otwórz Aplikację Podatnika KSeF
              </Button>

              <ol className="space-y-3">
                {[
                  { step: '1', text: 'Zaloguj się na podatki.gov.pl', sub: 'Profil zaufany lub e-dowód' },
                  { step: '2', text: `Wybierz firmę NIP: ${activeCompany.nip || '—'}`, sub: null },
                  { step: '3', text: 'Wygeneruj token autoryzacyjny', sub: 'Sekcja: Zarządzanie tokenami' },
                  { step: '4', text: 'Wklej token w pole powyżej i kliknij Zapisz', sub: null },
                ].map(({ step, text, sub }) => (
                  <li key={step} className="flex gap-3 items-start">
                    <span className="flex h-5 w-5 min-w-5 items-center justify-center rounded-full bg-blue-50 text-blue-600 text-xs font-semibold border border-blue-100">
                      {step}
                    </span>
                    <div>
                      <p className="text-sm">{text}</p>
                      {sub && <p className="text-xs text-muted-foreground">{sub}</p>}
                    </div>
                  </li>
                ))}
              </ol>
            </CardContent>
          </Card>

          {/* Footer Info */}
          <div className="flex items-start gap-3 px-1 pb-2">
            <Info className="h-4 w-4 text-muted-foreground flex-shrink-0 mt-0.5" />
            <p className="text-xs text-muted-foreground leading-relaxed">
              Aktualnie dostępne jest pobieranie faktur zakupowych z KSeF. Wysyłanie faktur sprzedażowych będzie dostępne wkrótce.
            </p>
          </div>
        </div>
      )}
    </div>
  )
}

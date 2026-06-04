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
  Info,
  ExternalLink,
  Loader2,
  Download,
  Calendar,
  Link2,
  Copy,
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
  
  // Auth link modal state
  const [isAuthLinkModalOpen, setIsAuthLinkModalOpen] = useState(false)
  const [authLink, setAuthLink] = useState<string | null>(null)
  const [isGeneratingAuthLink, setIsGeneratingAuthLink] = useState(false)
  const [authLinkError, setAuthLinkError] = useState('')
  
  // User role for admin-only features
  const [userRole, setUserRole] = useState<'admin' | 'accountant_admin' | 'super_admin' | 'accountant' | null>(null)
  
  // Fetch user role for admin-only features
  useEffect(() => {
    async function fetchUserRole() {
      try {
        const response = await fetch('/api/auth/me')
        if (response.ok) {
          const data = await response.json()
          setUserRole(data.user?.role || 'accountant')
        }
      } catch (error) {
        console.error('Error fetching user role:', error)
      }
    }
    
    fetchUserRole()
  }, [])
  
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
  
  // Handle auth_code from KSeF redirect - refresh integration status after auth
  useEffect(() => {
    // Check if page was redirected from KSeF with auth_code
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search)
      const authCode = params.get('auth_code')
      
      if (authCode && activeCompany) {
        console.log('[v0] Auth code detected in URL, refreshing integration...')
        
        // Small delay to ensure KSeF backend has updated
        const timer = setTimeout(() => {
          // Fetch integration again to get updated connection_status
          fetch(`/api/integrations/ksef?company_id=${activeCompany.id}`)
            .then(res => res.json())
            .then(data => {
              if (data.integration) {
                setIntegration(data.integration)
                console.log('[v0] Integration refreshed after auth:', data.integration.connection_status)
              }
            })
            .catch(err => console.error('[v0] Error refreshing integration:', err))
        }, 1000)
        
        return () => clearTimeout(timer)
      }
    }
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
        toast.success(`Pobrano ${data.downloaded_count} faktur, zapisano ${data.created_count} dokumentów`)
      } else if (!response.ok) {
        toast.error(data.message || data.error || 'Błąd synchronizacji')
      } else {
        toast.error(data.message || 'Błąd synchronizacji')
      }
    } catch (error) {
      console.error('Error syncing invoices:', error)
      toast.error('Błąd komunikacji z serwerem')
      setSyncResult({
        success: false,
        invoicesFetched: 0,
        documentsSaved: 0,
        duplicatesSkipped: 0,
        message: 'Błąd sieci - sprawdź połączenie',
        errors: ['Błąd sieci - sprawdź połączenie'],
      })
    } finally {
      setIsSyncing(false)
    }
  }
  
  const handleQuickSync = async (mode: 'new' | '30days' | 'full') => {
    if (!activeCompany) {
      toast.error('Brak aktywnej firmy')
      return
    }
    
    setIsSyncing(true)
    setSyncResult(null)
    
    let dateFrom: string
    let dateTo: string
    
    const today = new Date()
    dateTo = today.toISOString().split('T')[0]
    
    // Calculate date_from based on mode
    if (mode === 'new') {
      // Use last_sync_at or default to 7 days if no last sync
      if (integration?.last_sync_at) {
        dateFrom = integration.last_sync_at.split('T')[0]
      } else {
        const sevenDaysAgo = new Date(today)
        sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 7)
        dateFrom = sevenDaysAgo.toISOString().split('T')[0]
      }
    } else if (mode === '30days') {
      const thirtyDaysAgo = new Date(today)
      thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30)
      dateFrom = thirtyDaysAgo.toISOString().split('T')[0]
    } else {
      // mode === 'full' - get from 5 years ago
      const fiveYearsAgo = new Date(today)
      fiveYearsAgo.setFullYear(fiveYearsAgo.getFullYear() - 5)
      dateFrom = fiveYearsAgo.toISOString().split('T')[0]
    }
    
    try {
      const response = await fetch('/api/integrations/ksef/sync-invoices', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          company_id: activeCompany.id,
          date_from: dateFrom,
          date_to: dateTo,
          direction: 'incoming',
        }),
      })
      
      const data = await response.json()
      setSyncResult(data)
      
      if (response.ok && data.success) {
        toast.success(`Pobrano ${data.downloaded_count} faktur, zapisano ${data.created_count} dokumentów`)
        
        // Refresh integration data to update last_sync_at
        if (integration?.id) {
          const refreshResponse = await fetch(`/api/integrations/ksef/${integration.id}`)
          if (refreshResponse.ok) {
            const refreshedIntegration = await refreshResponse.json()
            setIntegration(refreshedIntegration)
          }
        }
      } else if (!response.ok) {
        toast.error(data.message || data.error || 'Błąd synchronizacji')
      } else {
        toast.error(data.message || 'Błąd synchronizacji')
      }
    } catch (error) {
      console.error('Error syncing invoices:', error)
      toast.error('Błąd komunikacji z serwerem')
      setSyncResult({
        success: false,
        invoicesFetched: 0,
        documentsSaved: 0,
        duplicatesSkipped: 0,
        message: 'Błąd sieci - sprawdź połączenie',
        errors: ['Błąd sieci - sprawdź połączenie'],
      })
    } finally {
      setIsSyncing(false)
    }
  }
  
  const handleGenerateAuthLink = async () => {
    if (!activeCompany) {
      toast.error('Brak aktywnej firmy')
      return
    }
    
    setIsGeneratingAuthLink(true)
    setAuthLinkError('')
    setAuthLink(null)
    
    try {
      const response = await fetch('/api/ksef/auth/generate-link', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          company_id: activeCompany.id,
        }),
      })
      
      const data = await response.json()
      
      if (response.ok && data.authUrl) {
        setAuthLink(data.authUrl)
        toast.success('Link wygenerowany pomyślnie')
      } else {
        setAuthLinkError(data.error || 'Błąd generowania linku')
        toast.error(data.error || 'Błąd generowania linku')
      }
    } catch (error) {
      console.error('Error generating auth link:', error)
      setAuthLinkError('Błąd komunikacji z serwerem')
      toast.error('Błąd komunikacji z serwerem')
    } finally {
      setIsGeneratingAuthLink(false)
    }
  }
  
  const handleCopyAuthLink = () => {
    if (!authLink) return
    
    if (navigator.clipboard && window.isSecureContext) {
      navigator.clipboard.writeText(authLink)
        .then(() => {
          toast.success('Link skopiowany do schowka')
        })
        .catch(() => {
          copyLinkFallback()
        })
    } else {
      copyLinkFallback()
    }
  }
  
  const copyLinkFallback = () => {
    try {
      const textarea = document.createElement('textarea')
      textarea.value = authLink!
      textarea.style.position = 'fixed'
      textarea.style.opacity = '0'
      document.body.appendChild(textarea)
      textarea.select()
      document.execCommand('copy')
      document.body.removeChild(textarea)
      toast.success('Link skopiowany do schowka')
    } catch (error) {
      toast.error('Nie można skopiować linku')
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

          {/* Quick Action: Configuration Wizard - Only show if not configured */}
          {(!integration || integration.connection_status === 'not_connected') && (
            <Card className="border-2 border-blue-100 bg-blue-50/50">
              <CardContent className="p-6 space-y-4">
                <div>
                  <p className="text-sm font-semibold text-blue-900 mb-2">KROK 1: Dane firmy klienta</p>
                  <div className="space-y-2">
                    <div className="p-2 rounded bg-white/50">
                      <p className="text-xs text-muted-foreground mb-0.5">Nazwa firmy</p>
                      <p className="text-sm font-medium">{activeCompany?.name}</p>
                    </div>
                    <div className="p-2 rounded bg-white/50">
                      <p className="text-xs text-muted-foreground mb-0.5">NIP</p>
                      <p className="text-sm font-medium font-mono">{activeCompany?.nip || 'Nie podano'}</p>
                    </div>
                  </div>
                </div>

                <div className="pt-4 border-t">
                  <p className="text-sm font-semibold text-blue-900 mb-3">KROK 2: Dane biura do nadania uprawnień</p>
                  <p className="text-xs text-muted-foreground mb-2">Przekaż poniższe dane do swojego klienta:</p>
                  <div className="p-3 rounded-lg border border-blue-300 bg-white">
                    <p className="font-medium text-sm">Twoja Super Księgowa</p>
                    <p className="font-mono text-sm mt-1">NIP: 7712928529</p>
                  </div>
                </div>

                <div className="flex gap-2">
                  <Button variant="outline" className="flex-1" onClick={() => {
                    const text = 'Twoja Super Księgowa\nNIP: 7712928529'
                    if (navigator.clipboard) navigator.clipboard.writeText(text)
                    toast.success('Skopiowano dane biura')
                  }}>
                    <Copy className="h-4 w-4 mr-2" />
                    Skopiuj dane biura
                  </Button>
                  <Button onClick={() => setIsAuthLinkModalOpen(true)} className="flex-1">
                    <Link2 className="h-4 w-4 mr-2" />
                    Wyślij link klientowi
                  </Button>
                </div>
              </CardContent>
            </Card>
          )}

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
                <div className="flex items-start gap-3 p-3 rounded-lg border border-green-200 bg-green-50">
                  <CheckCircle2 className="h-5 w-5 text-green-600 mt-0.5" />
                  <div className="flex-1">
                    <p className="font-medium text-sm text-green-900">Pobieranie faktur zakupowych</p>
                    <p className="text-xs text-green-700">Automatyczne pobieranie faktur kosztowych przypisanych do NIP</p>
                  </div>
                </div>

                <div className="flex items-start gap-3 p-3 rounded-lg border border-gray-200 bg-gray-50">
                  <Clock className="h-5 w-5 text-gray-400 mt-0.5" />
                  <div className="flex-1">
                    <p className="font-medium text-sm text-gray-600">Wysyłanie faktur sprzedażowych</p>
                    <p className="text-xs text-gray-500">Dostępne wkrótce</p>
                  </div>
                </div>
              </div>
              
              {/* Sync Button */}
              <div className="pt-4 border-t mt-4 flex gap-2">
                <Button
                  onClick={() => setIsSyncModalOpen(true)}
                  disabled={!integration?.encrypted_token || integration.connection_status !== 'connected'}
                  className="flex-1"
                >
                  <Download className="h-4 w-4 mr-2" />
                  Pobierz faktury z KSeF
                </Button>
                <Button
                  onClick={() => setIsAuthLinkModalOpen(true)}
                  variant="outline"
                  className="flex-1"
                >
                  <Link2 className="h-4 w-4 mr-2" />
                  Link dla klienta
                </Button>
              </div>
            </CardContent>
          </Card>

          {/* Auth Link Modal */}
          <Dialog open={isAuthLinkModalOpen} onOpenChange={setIsAuthLinkModalOpen}>
            <DialogContent className="max-w-md">
              <DialogHeader>
                <DialogTitle>Link do autoryzacji KSeF dla klienta</DialogTitle>
                <DialogDescription>Wyślij ten link do Twojego klienta aby autoryzował dostęp do KSeF</DialogDescription>
              </DialogHeader>
              
              <div className="space-y-4">
                {/* Company Info */}
                <div className="p-3 rounded-lg bg-muted">
                  <p className="text-xs text-muted-foreground mb-1">Firma</p>
                  <p className="font-medium text-sm">{activeCompany?.name}</p>
                  <p className="text-xs text-muted-foreground">NIP: {activeCompany?.nip}</p>
                </div>
                
                {/* Error */}
                {authLinkError && (
                  <Alert className="border-red-200 bg-red-50">
                    <AlertTriangle className="h-4 w-4 text-red-600" />
                    <AlertDescription className="text-red-800 text-sm">
                      {authLinkError}
                    </AlertDescription>
                  </Alert>
                )}
                
                {/* Auth Link */}
                {authLink && (
                  <div className="space-y-2">
                    <p className="text-sm text-muted-foreground">Link autoryzacji:</p>
                    <div className="p-3 bg-gray-50 rounded border border-gray-200 break-all">
                      <code className="text-xs font-mono text-gray-700">{authLink}</code>
                    </div>
                    <p className="text-xs text-muted-foreground">
                      Link wygasa za 24 godziny
                    </p>
                  </div>
                )}
                
                {/* Buttons */}
                <div className="flex gap-2 pt-2">
                  {!authLink ? (
                    <Button
                      onClick={handleGenerateAuthLink}
                      disabled={isGeneratingAuthLink}
                      className="flex-1"
                    >
                      {isGeneratingAuthLink ? (
                        <>
                          <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                          Generowanie...
                        </>
                      ) : (
                        <>
                          <Link2 className="h-4 w-4 mr-2" />
                          Wygeneruj link
                        </>
                      )}
                    </Button>
                  ) : (
                    <>
                      <Button
                        onClick={handleCopyAuthLink}
                        className="flex-1"
                      >
                        <Copy className="h-4 w-4 mr-2" />
                        Skopiuj link
                      </Button>
                      <Button
                        onClick={() => {
                          setAuthLink(null)
                          setAuthLinkError('')
                        }}
                        variant="outline"
                        className="flex-1"
                      >
                        Nowy link
                      </Button>
                    </>
                  )}
                </div>
              </div>
            </DialogContent>
          </Dialog>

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
                
                {/* Last Sync Info */}
                {integration?.last_sync_at && (
                  <div className="p-3 rounded-lg bg-blue-50 border border-blue-200">
                    <p className="text-xs text-muted-foreground mb-1">Ostatnia synchronizacja</p>
                    <p className="font-medium text-sm">{new Date(integration.last_sync_at).toLocaleString('pl-PL')}</p>
                  </div>
                )}
                
                {/* Sync Mode Buttons */}
                <div className="space-y-2">
                  {/* Button 1: Pobierz nowe faktury */}
                  <Button
                    onClick={() => handleQuickSync('new')}
                    disabled={isSyncing}
                    className="w-full justify-start"
                    variant="outline"
                  >
                    {isSyncing ? (
                      <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                    ) : (
                      <Download className="h-4 w-4 mr-2" />
                    )}
                    Pobierz nowe faktury
                    {integration?.last_sync_at && (
                      <span className="text-xs text-muted-foreground ml-auto">
                        od: {new Date(integration.last_sync_at).toLocaleDateString('pl-PL')}
                      </span>
                    )}
                  </Button>
                  
                  {/* Button 2: Synchronizuj ostatnie 30 dni */}
                  <Button
                    onClick={() => handleQuickSync('30days')}
                    disabled={isSyncing}
                    className="w-full justify-start"
                    variant="outline"
                  >
                    {isSyncing ? (
                      <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                    ) : (
                      <Download className="h-4 w-4 mr-2" />
                    )}
                    Synchronizuj ostatnie 30 dni
                  </Button>
                  
                  {/* Button 3: Pobierz pełne archiwum - only for admins */}
                  {(userRole === 'accountant_admin' || userRole === 'super_admin') && (
                    <Button
                      onClick={() => handleQuickSync('full')}
                      disabled={isSyncing}
                      className="w-full justify-start"
                      variant="outline"
                    >
                      {isSyncing ? (
                        <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                      ) : (
                        <Download className="h-4 w-4 mr-2" />
                      )}
                      Pobierz pełne archiwum
                      <span className="text-xs text-muted-foreground ml-auto">tylko dla admins</span>
                    </Button>
                  )}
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
                            <p className="text-xs mt-1">Pobrano: {syncResult.invoicesFetched || syncResult.downloaded_count || 0} faktur</p>
                            <p className="text-xs">Zapisano: {syncResult.documentsSaved || syncResult.created_count || 0} dokumentów</p>
                            {(syncResult.duplicatesSkipped || syncResult.duplicate_count || 0) > 0 && (
                              <p className="text-xs">Pominięto duplikaty: {syncResult.duplicatesSkipped || syncResult.duplicate_count || 0}</p>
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

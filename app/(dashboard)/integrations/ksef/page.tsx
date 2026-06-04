'use client'

import { useState, useEffect } from 'react'
import { Card, CardContent, CardDescription, CardHeader, CardTitle, CardFooter } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import { Checkbox } from '@/components/ui/checkbox'
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Separator } from '@/components/ui/separator'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { 
  ArrowLeft, 
  Building2, 
  CheckCircle2, 
  XCircle, 
  AlertTriangle, 
  Clock,
  Shield,
  FileText,
  RefreshCw,
  Save,
  Key,
  FileKey,
  Users,
  Info,
  ExternalLink,
  Loader2,
  Lock,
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

const AUTH_METHODS: { value: AuthMethod; label: string; icon: typeof Key; description: string }[] = [
  {
    value: 'token',
    label: 'Token KSeF',
    icon: Key,
    description: 'Token autoryzacyjny wygenerowany w Aplikacji Podatnika',
  },
  {
    value: 'certificate',
    label: 'Certyfikat KSeF',
    icon: FileKey,
    description: 'Certyfikat kwalifikowany lub piecz elektroniczna',
  },
  {
    value: 'accountant_authorization',
    label: 'Uprawnienie biura rachunkowego',
    icon: Users,
    description: 'Autoryzacja na podstawie pelnomocnictwa',
  },
]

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

    // Walidacja NIP - może być null dla firm z Supabase
    const companyNip = activeCompany.nip
    if (!companyNip || companyNip.trim() === '') {
      toast.error('Firma nie ma uzupełnionego NIP. Uzupełnij NIP firmy w ustawieniach przed konfiguracją KSeF.')
      return
    }

    // Ostrzeżenie gdy brak tokena i nie ma jeszcze integracji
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
        
        // Pokaż szczegółowe informacje o zapisie
        if (data.tokenSaved) {
          toast.success('Token zaszyfrowany i zapisany pomyślnie')
        } else if (token) {
          toast.warning('Integracja zapisana, ale token nie został zmieniony')
        } else {
          toast.success('Integracja KSeF zaktualizowana pomyślnie')
        }
        
        console.log('[KSeF Save] Success - tokenSaved:', data.tokenSaved)
      } else {
        // Pokaż konkretny błąd z serwera
        const errorMsg = data.error || `Błąd serwera (${response.status})`
        toast.error(`Błąd zapisu: ${errorMsg}`)
        console.error('[KSeF Save] Server error:', response.status, data)
      }
    } catch (error) {
      console.error('[KSeF Save] Network error:', error)
      toast.error('Błąd sieci — sprawd�� połączenie i spróbuj ponownie')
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
        // Refresh integration data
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
    <div className="p-6 space-y-6 max-w-4xl">
      {/* Header */}
      <div className="flex items-center gap-4">
        <Link href="/integrations">
          <Button variant="ghost" size="icon">
            <ArrowLeft className="h-4 w-4" />
          </Button>
        </Link>
        <div>
          <h1 className="text-2xl font-bold">Integracja KSeF</h1>
          <p className="text-muted-foreground">
            Krajowy System e-Faktur - konfiguracja dla {activeCompany.name}
          </p>
        </div>
      </div>
      
      {/* Information Alert */}
      <Alert className="border-blue-200 bg-blue-50">
        <Info className="h-4 w-4 text-blue-600" />
        <AlertDescription className="text-blue-800">
          <strong>Status:</strong> Integracja KSeF jest gotowa. Token będzie zaszyfrowany i bezpiecznie przechowywany. Rzeczywista synchronizacja faktur wymaga aktywacji klienta API KSeF.
        </AlertDescription>
      </Alert>
      
      {isLoading ? (
        <div className="flex items-center justify-center py-12">
          <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
        </div>
      ) : (
        <div className="grid gap-6">
          {/* Status Card with Diagnostics */}
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Shield className="h-5 w-5" />
                Status integracji i diagnostyka
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="flex items-center gap-4">
                <div className={`p-3 rounded-full ${statusConfig.color}`}>
                  <StatusIcon className="h-6 w-6" />
                </div>
                <div className="flex-1">
                  <Badge className={statusConfig.color}>
                    {statusConfig.label}
                  </Badge>
                  <p className="text-sm text-muted-foreground mt-1">
                    {statusConfig.description}
                  </p>
                </div>
              </div>
              
              {/* Diagnostics Grid */}
              <div className="grid gap-3 pt-4 border-t">
                <div className="flex justify-between items-center text-sm">
                  <span className="text-muted-foreground">Status zapisu tokena:</span>
                  <span className="font-medium">
                    {integration?.encrypted_token ? (
                      <span className="text-green-600">✓ Token zapisany</span>
                    ) : (
                      <span className="text-amber-600">○ Brak tokena</span>
                    )}
                  </span>
                </div>
                
                <div className="flex justify-between items-center text-sm">
                  <span className="text-muted-foreground">NIP firmy:</span>
                  <span className="font-medium font-mono">
                    {activeCompany.nip ? (
                      <span className="text-green-600">✓ {activeCompany.nip}</span>
                    ) : (
                      <span className="text-red-600">✗ Brak NIP — zapis niemożliwy</span>
                    )}
                  </span>
                </div>

                <div className="flex justify-between items-center text-sm">
                  <span className="text-muted-foreground">Szyfrowanie tokenów:</span>
                  <span className="font-medium">
                    <span className="text-muted-foreground italic text-xs">Weryfikowane przy zapisie</span>
                  </span>
                </div>
                
                <div className="flex justify-between items-center text-sm">
                  <span className="text-muted-foreground">Integracja:</span>
                  <span className="font-medium">
                    {integration?.enabled ? (
                      <span className="text-green-600">✓ Aktywna</span>
                    ) : (
                      <span className="text-red-600">✗ Nieaktywna</span>
                    )}
                  </span>
                </div>
                
                <div className="flex justify-between items-center text-sm">
                  <span className="text-muted-foreground">Pobieranie faktur:</span>
                  <span className="font-medium">
                    {integration?.can_receive_invoices ? (
                      <span className="text-green-600">✓ Włączone</span>
                    ) : (
                      <span className="text-gray-600">○ Wyłączone</span>
                    )}
                  </span>
                </div>
                
                {integration?.last_sync_at && (
                  <div className="flex justify-between items-center text-sm">
                    <span className="text-muted-foreground">Ostatnia synchronizacja:</span>
                    <span className="font-medium">
                      {new Date(integration.last_sync_at).toLocaleString('pl-PL')}
                    </span>
                  </div>
                )}
                
                {integration?.last_verified_at && (
                  <div className="flex justify-between items-center text-sm">
                    <span className="text-muted-foreground">Ostatnia weryfikacja:</span>
                    <span className="font-medium">
                      {new Date(integration.last_verified_at).toLocaleString('pl-PL')}
                    </span>
                  </div>
                )}
                
                {integration?.last_error && (
                  <div className="p-3 rounded bg-red-50 border border-red-200">
                    <p className="text-xs font-medium text-red-600">Ostatni błąd:</p>
                    <p className="text-xs text-red-700 mt-1">{integration.last_error}</p>
                  </div>
                )}
              </div>
            </CardContent>
          </Card>
          
          {/* Company Data Card */}
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Building2 className="h-5 w-5" />
                Dane firmy
              </CardTitle>
              <CardDescription>
                Dane pobrane z aktualnie wybranej firmy
              </CardDescription>
            </CardHeader>
            <CardContent>
              <div className="grid gap-4 sm:grid-cols-3">
                <div>
                  <Label className="text-xs text-muted-foreground">Nazwa firmy</Label>
                  <p className="font-medium">{activeCompany.name}</p>
                </div>
                <div>
                  <Label className="text-xs text-muted-foreground">NIP</Label>
                  <p className="font-mono font-medium">{activeCompany.nip}</p>
                </div>
                <div>
                  <Label className="text-xs text-muted-foreground">ID firmy</Label>
                  <p className="font-mono text-sm text-muted-foreground">{activeCompany.id}</p>
                </div>
              </div>
            </CardContent>
          </Card>
          
          {/* Auth Method Card */}
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Key className="h-5 w-5" />
                Metoda uwierzytelnienia
              </CardTitle>
              <CardDescription>
                Wybierz sposob autoryzacji z KSeF
              </CardDescription>
            </CardHeader>
            <CardContent>
              <RadioGroup value={authMethod} onValueChange={(v) => setAuthMethod(v as AuthMethod)}>
                <div className="grid gap-3">
                  {AUTH_METHODS.map((method) => {
                    const Icon = method.icon
                    return (
                      <div key={method.value} className="flex items-start space-x-3">
                        <RadioGroupItem value={method.value} id={method.value} className="mt-1" />
                        <Label htmlFor={method.value} className="flex-1 cursor-pointer">
                          <div className="flex items-center gap-2">
                            <Icon className="h-4 w-4 text-muted-foreground" />
                            <span className="font-medium">{method.label}</span>
                          </div>
                          <p className="text-sm text-muted-foreground mt-0.5">
                            {method.description}
                          </p>
                        </Label>
                      </div>
                    )
                  })}
                </div>
              </RadioGroup>
              
              {/* Authorization data section - appears below selected method */}
              {authMethod === 'token' && (
                <div className="mt-6 pt-6 border-t space-y-4">
                  <div className="space-y-2">
                    <Label htmlFor="token">Token KSeF</Label>
                    <Input
                      id="token"
                      type="password"
                      placeholder={integration ? '****************' : 'Wklej token autoryzacyjny'}
                      value={token}
                      onChange={(e) => setToken(e.target.value)}
                    />
                    {integration && (
                      <p className="text-xs text-muted-foreground">
                        Token jest juz zapisany. Pozostaw puste aby zachowac istniejacy token.
                      </p>
                    )}
                    {(!activeCompany.nip || activeCompany.nip.trim() === '') && (
                      <Alert className="border-red-200 bg-red-50 mt-2">
                        <AlertTriangle className="h-4 w-4 text-red-600" />
                        <AlertDescription className="text-red-800">
                          Firma nie ma uzupełnionego NIP. Uzupełnij NIP w <Link href="/companies" className="underline">ustawieniach firmy</Link> przed konfiguracją KSeF.
                        </AlertDescription>
                      </Alert>
                    )}
                  </div>
                  <div className="flex gap-3 pt-2">
                    <Button onClick={handleSave} disabled={isSaving}>
                      {isSaving ? (
                        <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                      ) : (
                        <Save className="h-4 w-4 mr-2" />
                      )}
                      Zapisz integracje
                    </Button>
                    <Button 
                      variant="outline" 
                      onClick={handleTestConnection}
                      disabled={isTesting || (!integration?.encrypted_token && !token)}
                    >
                      {isTesting ? (
                        <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                      ) : (
                        <RefreshCw className="h-4 w-4 mr-2" />
                      )}
                      Sprawdz polaczenie
                    </Button>
                  </div>
                </div>
              )}
              
              {authMethod === 'certificate' && (
                <div className="mt-6 pt-6 border-t space-y-4">
                  <div className="text-sm text-muted-foreground p-4 bg-muted rounded">
                    <p className="font-medium mb-2">Certyfikat KSeF</p>
                    <p>Funkcja certyfikatu KSeF będzie dostępna wkrótce.</p>
                  </div>
                </div>
              )}
              
              {authMethod === 'office_approval' && (
                <div className="mt-6 pt-6 border-t space-y-4">
                  <div className="text-sm text-muted-foreground p-4 bg-muted rounded">
                    <p className="font-medium mb-2">Zatwierdzenie Biura Rachunkowego</p>
                    <p>Funkcja zatwierdzenia biura rachunkowego będzie dostępna wkrótce.</p>
                  </div>
                </div>
              )}
            </CardContent>
          </Card>
          
          {/* Scope Card */}
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <FileText className="h-5 w-5" />
                Zakres integracji
              </CardTitle>
              <CardDescription>
                Wybierz funkcje do wlaczenia
              </CardDescription>
            </CardHeader>
            <CardContent>
              <div className="space-y-4">
                <div className="flex items-start space-x-3">
                  <Checkbox 
                    id="receive" 
                    checked={canReceiveInvoices}
                    onCheckedChange={(checked) => setCanReceiveInvoices(checked as boolean)}
                  />
                  <div className="flex-1">
                    <Label htmlFor="receive" className="cursor-pointer font-medium">
                      Pobieranie faktur kosztowych z KSeF
                    </Label>
                    <p className="text-sm text-muted-foreground">
                      Automatyczne pobieranie faktur zakupowych przypisanych do NIP firmy
                    </p>
                  </div>
                  <Badge variant="outline" className="text-green-600 border-green-600">
                    Aktywne
                  </Badge>
                </div>
                
                <Separator />
                
                <div className="flex items-start space-x-3 opacity-60">
                  <Checkbox 
                    id="send" 
                    checked={canSendInvoices}
                    disabled
                  />
                  <div className="flex-1">
                    <Label htmlFor="send" className="cursor-not-allowed font-medium">
                      Wysylanie faktur sprzedazowych do KSeF
                    </Label>
                    <p className="text-sm text-muted-foreground">
                      Automatyczne wysylanie wystawionych faktur do KSeF
                    </p>
                  </div>
                  <Badge variant="outline" className="text-amber-600 border-amber-600">
                    Wkrotce
                  </Badge>
                </div>
              </div>
            </CardContent>
          </Card>
          
          {/* Instructions Card */}
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Info className="h-5 w-5" />
                Instrukcja konfiguracji
              </CardTitle>
              <CardDescription>
                Wykonaj ponizsze kroki aby skonfigurowac integracje
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-6">
              {/* Action Button */}
              <div className="p-4 rounded-lg bg-blue-50 border border-blue-200">
                <Button 
                  className="w-full mb-3"
                  size="lg"
                  onClick={() => window.open('https://ksef.podatki.gov.pl/aplikacja-podatnika-ksef-20/', '_blank')}
                >
                  <ExternalLink className="h-4 w-4 mr-2" />
                  Otwórz Aplikacje Podatnika KSeF
                </Button>
                <p className="text-sm text-gray-700">
                  Zaloguj się w oficjalnej Aplikacji Podatnika KSeF, wybierz firme, wygeneruj token albo certyfikat, a następnie wróć tutaj i wklej dane autoryzacji.
                </p>
              </div>

              {/* Instructions Steps */}
              <ol className="space-y-3 text-sm">
                <li className="flex gap-3">
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground text-xs font-medium">1</span>
                  <div>
                    <p className="font-medium">Kliknij przycisk aby otworzyc Aplikacje Podatnika KSeF 2.0</p>
                    <p className="text-xs text-muted-foreground">Otworzy się nowa karta z serwisem podatki.gov.pl</p>
                  </div>
                </li>
                <li className="flex gap-3">
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground text-xs font-medium">2</span>
                  <p>Zaloguj sie swoimi danymi (login i haslo z podatki.gov.pl)</p>
                </li>
                <li className="flex gap-3">
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground text-xs font-medium">3</span>
                  <p>Wybierz firme (NIP: {activeCompany.nip})</p>
                </li>
                <li className="flex gap-3">
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground text-xs font-medium">4</span>
                  <p>Wygeneruj token autoryzacyjny lub przygotuj certyfikat</p>
                </li>
                <li className="flex gap-3">
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground text-xs font-medium">5</span>
                  <p>Upewnij sie, ze masz uprawnienie do przegladania/odbierania faktur</p>
                </li>
                <li className="flex gap-3">
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground text-xs font-medium">6</span>
                  <p>Wróć tutaj i wklej token ponizej</p>
                </li>
                <li className="flex gap-3">
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground text-xs font-medium">7</span>
                  <p>Kliknij &quot;Zapisz integracje&quot; a nastepnie &quot;Sprawdz polaczenie&quot;</p>
                </li>
              </ol>
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  )
}

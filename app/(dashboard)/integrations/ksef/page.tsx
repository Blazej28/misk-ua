'use client'

import { useState, useEffect } from 'react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { 
  ArrowLeft,
  CheckCircle2,
  XCircle,
  AlertTriangle,
  Clock,
  Loader2,
  Download,
  Trash2,
  ChevronDown,
  ChevronUp,
  RefreshCw,
  Copy,
} from 'lucide-react'
import Link from 'next/link'
import { useApp } from '@/lib/context'
import { toast } from 'sonner'

type ConnectionStatus = 'not_connected' | 'token_saved' | 'connected' | 'error'

interface KSeFIntegration {
  id: string
  company_id: string
  nip: string
  enabled: boolean
  auth_method: string
  connection_status: ConnectionStatus
  last_verified_at: string | null
  last_sync_at: string | null
  last_error: string | null
  created_at: string
  updated_at: string
}

interface SyncHistoryRecord {
  id: string
  company_id: string
  direction: string
  date_from: string
  date_to: string
  downloaded_count: number
  created_count: number
  duplicate_count: number
  status: 'success' | 'error'
  error_message: string | null
  synced_at: string
}

const STATUS_LABELS: Record<ConnectionStatus, { label: string; color: string; icon: any; description: string }> = {
  not_connected: {
    label: 'Niepołączono',
    color: 'text-gray-600',
    icon: Clock,
    description: 'Brak tokena KSeF',
  },
  token_saved: {
    label: 'Token zapisany',
    color: 'text-blue-600',
    icon: AlertTriangle,
    description: 'Token został zapisany',
  },
  connected: {
    label: 'Połączono',
    color: 'text-green-600',
    icon: CheckCircle2,
    description: 'Połączenie aktywne',
  },
  error: {
    label: 'Błąd połączenia',
    color: 'text-red-600',
    icon: XCircle,
    description: 'Błąd autoryzacji',
  },
}

export default function KsefIntegrationPage() {
  const { activeCompany } = useApp()
  
  const [integration, setIntegration] = useState<KSeFIntegration | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [isVerifying, setIsVerifying] = useState(false)
  const [isSaving, setIsSaving] = useState(false)
  const [token, setToken] = useState('')
  const [showHowTo, setShowHowTo] = useState(false)
  const [syncHistory, setSyncHistory] = useState<SyncHistoryRecord[]>([])
  const [isSyncing, setIsSyncing] = useState(false)
  const [userRole, setUserRole] = useState<string | null>(null)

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

  // Fetch integration and verify connection on load
  useEffect(() => {
    async function fetchAndVerify() {
      if (!activeCompany) return

      setIsLoading(true)
      try {
        const response = await fetch(`/api/integrations/ksef?company_id=${activeCompany.id}`)
        const data = await response.json()

        if (data.integration) {
          setIntegration(data.integration)
          
          // Auto-verify connection if token exists
          if (data.integration.auth_method === 'token') {
            await verifyConnection(data.integration.id)
          }
        }

        // Fetch sync history
        const historyResponse = await fetch(`/api/integrations/ksef/history?company_id=${activeCompany.id}`)
        if (historyResponse.ok) {
          const historyData = await historyResponse.json()
          setSyncHistory(historyData.history || [])
        }
      } catch (error) {
        console.error('Error fetching integration:', error)
      } finally {
        setIsLoading(false)
      }
    }

    fetchAndVerify()
  }, [activeCompany])

  const verifyConnection = async (integrationId?: string) => {
    if (!activeCompany) return

    setIsVerifying(true)
    try {
      const response = await fetch(`/api/integrations/ksef/verify`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ company_id: activeCompany.id }),
      })

      const data = await response.json()
      if (data.integration) {
        setIntegration(data.integration)
        if (data.integration.connection_status === 'connected') {
          toast.success('Połączenie z KSeF aktywne')
        } else if (data.integration.connection_status === 'error') {
          toast.error(`Błąd: ${data.integration.last_error}`)
        }
      }
    } catch (error) {
      console.error('Error verifying connection:', error)
      toast.error('Błąd weryfikacji połączenia')
    } finally {
      setIsVerifying(false)
    }
  }

  const handleSaveToken = async () => {
    if (!activeCompany) {
      toast.error('Brak aktywnej firmy')
      return
    }

    if (!token.trim()) {
      toast.error('Wpisz token KSeF')
      return
    }

    setIsSaving(true)
    try {
      const response = await fetch('/api/integrations/ksef', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          company_id: activeCompany.id,
          nip: activeCompany.nip,
          auth_method: 'token',
          token: token,
          environment: 'production',
        }),
      })

      const data = await response.json()
      if (data.integration) {
        setIntegration(data.integration)
        setToken('')
        toast.success('Token zapisany. Testowanie połączenia...')

        // Auto-verify after saving
        setTimeout(() => verifyConnection(), 500)
      } else {
        toast.error(data.error || 'Błąd przy zapisie tokena')
      }
    } catch (error) {
      console.error('Error saving token:', error)
      toast.error('Błąd komunikacji')
    } finally {
      setIsSaving(false)
    }
  }

  const handleDeleteToken = async () => {
    if (!integration || !confirm('Czy na pewno chcesz usunąć token KSeF?')) return

    setIsSaving(true)
    try {
      const response = await fetch(`/api/integrations/ksef/${integration.id}`, {
        method: 'DELETE',
      })

      if (response.ok) {
        setIntegration(null)
        setToken('')
        toast.success('Token usunięty')
      } else {
        toast.error('Błąd przy usunięciu tokena')
      }
    } catch (error) {
      console.error('Error deleting token:', error)
      toast.error('Błąd komunikacji')
    } finally {
      setIsSaving(false)
    }
  }

  const handleSyncNew = async () => {
    if (!activeCompany || !integration || integration.connection_status !== 'connected') {
      toast.error('Połączenie z KSeF nie jest aktywne')
      return
    }

    setIsSyncing(true)
    try {
      const today = new Date().toISOString().split('T')[0]
      const dateFrom = integration.last_sync_at
        ? new Date(integration.last_sync_at).toISOString().split('T')[0]
        : new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString().split('T')[0]

      const response = await fetch('/api/integrations/ksef/sync-invoices', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          company_id: activeCompany.id,
          date_from: dateFrom,
          date_to: today,
          direction: 'incoming',
        }),
      })

      const data = await response.json()
      if (data.success) {
        toast.success(
          `Pobrano ${data.downloaded_count} faktur, zapisano ${data.created_count} dokumentów`
        )
        
        // Refresh integration to update last_sync_at
        const refreshResponse = await fetch(`/api/integrations/ksef?company_id=${activeCompany.id}`)
        if (refreshResponse.ok) {
          const refreshData = await refreshResponse.json()
          if (refreshData.integration) {
            setIntegration(refreshData.integration)
          }
        }

        // Refresh history
        const historyResponse = await fetch(`/api/integrations/ksef/history?company_id=${activeCompany.id}`)
        if (historyResponse.ok) {
          const historyData = await historyResponse.json()
          setSyncHistory(historyData.history || [])
        }
      } else {
        toast.error(data.message || 'Błąd synchronizacji')
      }
    } catch (error) {
      console.error('Error syncing:', error)
      toast.error('Błąd komunikacji')
    } finally {
      setIsSyncing(false)
    }
  }

  const handleSync30Days = async () => {
    if (!activeCompany || !integration || integration.connection_status !== 'connected') {
      toast.error('Połączenie z KSeF nie jest aktywne')
      return
    }

    setIsSyncing(true)
    try {
      const today = new Date().toISOString().split('T')[0]
      const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString().split('T')[0]

      const response = await fetch('/api/integrations/ksef/sync-invoices', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          company_id: activeCompany.id,
          date_from: thirtyDaysAgo,
          date_to: today,
          direction: 'incoming',
        }),
      })

      const data = await response.json()
      if (data.success) {
        toast.success(
          `Pobrano ${data.downloaded_count} faktur, zapisano ${data.created_count} dokumentów`
        )
      } else {
        toast.error(data.message || 'Błąd synchronizacji')
      }
    } catch (error) {
      console.error('Error syncing:', error)
      toast.error('Błąd komunikacji')
    } finally {
      setIsSyncing(false)
    }
  }

  const handleSyncArchive = async () => {
    if (!activeCompany || !integration || integration.connection_status !== 'connected') {
      toast.error('Połączenie z KSeF nie jest aktywne')
      return
    }

    if (!confirm('Pobieranie pełnego archiwum może trwać kilka minut. Kontynuować?')) return

    setIsSyncing(true)
    try {
      const today = new Date().toISOString().split('T')[0]
      const fiveYearsAgo = new Date(Date.now() - 5 * 365 * 24 * 60 * 60 * 1000).toISOString().split('T')[0]

      const response = await fetch('/api/integrations/ksef/sync-invoices', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          company_id: activeCompany.id,
          date_from: fiveYearsAgo,
          date_to: today,
          direction: 'incoming',
        }),
      })

      const data = await response.json()
      if (data.success) {
        toast.success(
          `Pobrano ${data.downloaded_count} faktur, zapisano ${data.created_count} dokumentów`
        )
      } else {
        toast.error(data.message || 'Błąd synchronizacji')
      }
    } catch (error) {
      console.error('Error syncing:', error)
      toast.error('Błąd komunikacji')
    } finally {
      setIsSyncing(false)
    }
  }

  if (isLoading) {
    return (
      <div className="flex items-center justify-center min-h-screen">
        <div className="text-center">
          <Loader2 className="h-8 w-8 animate-spin mx-auto mb-2" />
          <p className="text-sm text-muted-foreground">Ładowanie konfiguracji KSeF...</p>
        </div>
      </div>
    )
  }

  const statusConfig = integration ? STATUS_LABELS[integration.connection_status] : STATUS_LABELS.not_connected
  const StatusIcon = statusConfig.icon

  return (
    <div className="space-y-6 max-w-4xl">
      {/* Header */}
      <div className="flex items-center gap-3 mb-6">
        <Link href="/integrations">
          <Button variant="ghost" size="icon">
            <ArrowLeft className="h-4 w-4" />
          </Button>
        </Link>
        <div>
          <h1 className="text-2xl font-bold">Integracja KSeF</h1>
          <p className="text-sm text-muted-foreground">{activeCompany?.name}</p>
        </div>
      </div>

      {/* SEKCJA 1: Status połączenia */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-lg">Status połączenia z KSeF</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex items-start justify-between">
            <div>
              <p className="text-sm text-muted-foreground mb-2">Firma</p>
              <p className="font-semibold">{activeCompany?.name}</p>
              <p className="text-sm text-muted-foreground">NIP: {activeCompany?.nip}</p>
            </div>
            <div className="text-right">
              <div className={`flex items-center gap-2 text-sm font-medium ${statusConfig.color}`}>
                <StatusIcon className="h-4 w-4" />
                {statusConfig.label}
              </div>
              <p className="text-xs text-muted-foreground mt-1">{statusConfig.description}</p>
            </div>
          </div>

          {isVerifying && (
            <Alert>
              <Loader2 className="h-4 w-4 animate-spin" />
              <AlertDescription>Sprawdzam połączenie z KSeF…</AlertDescription>
            </Alert>
          )}

          {integration?.last_verified_at && (
            <div className="text-xs text-muted-foreground">
              <p>Ostatnia weryfikacja: {new Date(integration.last_verified_at).toLocaleString('pl-PL')}</p>
              {integration.last_sync_at && (
                <p>Ostatnia synchronizacja: {new Date(integration.last_sync_at).toLocaleString('pl-PL')}</p>
              )}
              {integration.last_error && (
                <p className="text-red-600 mt-1">Ostatni błąd: {integration.last_error}</p>
              )}
            </div>
          )}
        </CardContent>
      </Card>

      {/* SEKCJA 2: Jak uzyskać token */}
      <Card>
        <CardHeader className="pb-3">
          <button
            onClick={() => setShowHowTo(!showHowTo)}
            className="flex items-center justify-between w-full hover:opacity-75 transition"
          >
            <CardTitle className="text-lg">Jak uzyskać token KSeF?</CardTitle>
            {showHowTo ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
          </button>
        </CardHeader>
        {showHowTo && (
          <CardContent className="space-y-4 text-sm">
            <p className="text-muted-foreground">
              Aby SuperKsięgowa mogła pobierać faktury z KSeF, właściciel firmy musi wygenerować token w Aplikacji Podatnika KSeF i wkleić go tutaj.
            </p>
            <ol className="space-y-2 list-decimal list-inside text-muted-foreground">
              <li>Zaloguj się do Aplikacji Podatnika KSeF</li>
              <li>Wybierz właściwą firmę / NIP</li>
              <li>Przejdź do sekcji tokenów / uwierzytelnienia</li>
              <li>Wygeneruj token z uprawnieniem do pobierania faktur</li>
              <li>Skopiuj token</li>
              <li>Wklej token w SuperKsięgowej</li>
              <li>Kliknij „Zapisz i testuj połączenie"</li>
            </ol>
            <Alert>
              <AlertDescription className="text-xs">
                <strong>Ważne:</strong> Token jest przechowywany po stronie serwera w formie zaszyfrowanej. Nie pokazujemy go ponownie po zapisaniu.
              </AlertDescription>
            </Alert>
          </CardContent>
        )}
      </Card>

      {/* SEKCJA 3: Token KSeF */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-lg">Token KSeF</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          {integration ? (
            <>
              <Badge variant="outline" className="w-fit">
                <CheckCircle2 className="h-3 w-3 mr-1" />
                Token zapisany
              </Badge>
              <div className="text-sm text-muted-foreground">
                Zapisane: {new Date(integration.created_at).toLocaleString('pl-PL')}
              </div>
              <Button
                onClick={handleDeleteToken}
                disabled={isSaving}
                variant="destructive"
                size="sm"
              >
                <Trash2 className="h-4 w-4 mr-2" />
                Usuń token
              </Button>
            </>
          ) : (
            <>
              <div className="text-sm text-muted-foreground">
                Token nie został jeszcze dodany
              </div>
              <Input
                placeholder="Wklej tutaj token z KSeF…"
                type="password"
                value={token}
                onChange={(e) => setToken(e.target.value)}
              />
              <Button
                onClick={handleSaveToken}
                disabled={isSaving || !token}
                className="w-full"
              >
                {isSaving ? (
                  <>
                    <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                    Zapisuję i testuję…
                  </>
                ) : (
                  <>
                    <CheckCircle2 className="h-4 w-4 mr-2" />
                    Zapisz i testuj połączenie
                  </>
                )}
              </Button>
            </>
          )}
        </CardContent>
      </Card>

      {/* SEKCJA 4: Pobieranie faktur */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-lg">Pobieranie faktur</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <Button
            onClick={handleSyncNew}
            disabled={isSyncing || integration?.connection_status !== 'connected'}
            className="w-full"
            size="lg"
          >
            {isSyncing ? (
              <>
                <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                Pobieranie…
              </>
            ) : (
              <>
                <Download className="h-4 w-4 mr-2" />
                Pobierz nowe faktury
              </>
            )}
          </Button>

          <Button
            onClick={handleSync30Days}
            disabled={isSyncing || integration?.connection_status !== 'connected'}
            variant="outline"
            className="w-full"
          >
            <Download className="h-4 w-4 mr-2" />
            Synchronizuj ostatnie 30 dni
          </Button>

          {(userRole === 'super_admin' || userRole === 'accountant_admin') && (
            <Button
              onClick={handleSyncArchive}
              disabled={isSyncing || integration?.connection_status !== 'connected'}
              variant="outline"
              className="w-full"
            >
              <Download className="h-4 w-4 mr-2" />
              Pobierz pełne archiwum (tylko dla admins)
            </Button>
          )}
        </CardContent>
      </Card>

      {/* SEKCJA 5: Historia synchronizacji */}
      {syncHistory.length > 0 && (
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-lg">Historia synchronizacji</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b">
                    <th className="text-left py-2 px-2">Data</th>
                    <th className="text-left py-2 px-2">Typ</th>
                    <th className="text-right py-2 px-2">Pobrane</th>
                    <th className="text-right py-2 px-2">Nowe</th>
                    <th className="text-right py-2 px-2">Duplikaty</th>
                    <th className="text-left py-2 px-2">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {syncHistory.slice(0, 10).map((record) => (
                    <tr key={record.id} className="border-b hover:bg-muted/50">
                      <td className="py-2 px-2 text-xs">
                        {new Date(record.synced_at).toLocaleDateString('pl-PL')}
                      </td>
                      <td className="py-2 px-2">
                        <Badge variant="outline" className="text-xs">
                          {record.direction === 'incoming' ? 'Przychodzące' : 'Wychodzące'}
                        </Badge>
                      </td>
                      <td className="py-2 px-2 text-right">{record.downloaded_count}</td>
                      <td className="py-2 px-2 text-right">{record.created_count}</td>
                      <td className="py-2 px-2 text-right">{record.duplicate_count}</td>
                      <td className="py-2 px-2">
                        {record.status === 'success' ? (
                          <Badge className="bg-green-500/10 text-green-600 border-green-500/20">
                            Sukces
                          </Badge>
                        ) : (
                          <Badge variant="destructive">{record.error_message || 'Błąd'}</Badge>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  )
}

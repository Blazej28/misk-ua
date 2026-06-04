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
  ExternalLink,
  Upload,
} from 'lucide-react'
import Link from 'next/link'
import { useApp } from '@/lib/context'
import { toast } from 'sonner'

type CertificateStatus = 'not_provided' | 'active' | 'expired' | 'error'
type ConnectionStatus = 'not_connected' | 'connected' | 'auth_error' | 'error'

interface KSeFIntegration {
  id: string
  company_id: string
  nip: string
  enabled: boolean
  auth_method: string
  connection_status: ConnectionStatus
  certificate_status: CertificateStatus
  certificate_name: string | null
  certificate_valid_from: string | null
  certificate_valid_to: string | null
  last_verified_at: string | null
  last_connection_test_at: string | null
  last_sync_at: string | null
  last_error: string | null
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

const CERTIFICATE_STATUS_LABELS: Record<CertificateStatus, { label: string; color: string; icon: any }> = {
  not_provided: { label: 'Brak certyfikatu', color: 'text-gray-600', icon: AlertTriangle },
  active: { label: 'Certyfikat aktywny', color: 'text-green-600', icon: CheckCircle2 },
  expired: { label: 'Certyfikat wygasł', color: 'text-orange-600', icon: Clock },
  error: { label: 'Błąd certyfikatu', color: 'text-red-600', icon: XCircle },
}

export default function KsefIntegrationPage() {
  const { activeCompany } = useApp()

  const [integration, setIntegration] = useState<KSeFIntegration | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [isVerifying, setIsVerifying] = useState(false)
  const [isSaving, setIsSaving] = useState(false)
  const [isSyncing, setIsSyncing] = useState(false)
  const [certificateFile, setCertificateFile] = useState<File | null>(null)
  const [privateKeyFile, setPrivateKeyFile] = useState<File | null>(null)
  const [certificateName, setCertificateName] = useState('')
  const [syncHistory, setSyncHistory] = useState<SyncHistoryRecord[]>([])
  const [showHowTo, setShowHowTo] = useState(false)
  const [userRole, setUserRole] = useState<string | null>(null)

  // Fetch user role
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

  // Fetch integration data
  useEffect(() => {
    async function fetchIntegration() {
      if (!activeCompany) return

      setIsLoading(true)
      try {
        const response = await fetch(`/api/integrations/ksef?company_id=${activeCompany.id}`)
        const data = await response.json()

        if (data.integration) {
          setIntegration(data.integration)
          setCertificateName(data.integration.certificate_name || '')
        }
      } catch (error) {
        console.error('Error fetching integration:', error)
      } finally {
        setIsLoading(false)
      }
    }

    fetchIntegration()
  }, [activeCompany])

  // Auto-test connection after loading integration
  useEffect(() => {
    if (integration && integration.certificate_status === 'active' && integration.connection_status !== 'connected') {
      const timer = setTimeout(() => {
        handleTestConnection()
      }, 1000)
      return () => clearTimeout(timer)
    }
  }, [integration?.id])

  const handleTestConnection = async () => {
    if (!activeCompany) return

    setIsVerifying(true)
    try {
      const response = await fetch('/api/integrations/ksef/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ company_id: activeCompany.id }),
      })

      const data = await response.json()

      if (response.ok && data.success) {
        toast.success('Połączenie z KSeF udane')
        // Refresh integration data
        const refreshResponse = await fetch(`/api/integrations/ksef?company_id=${activeCompany.id}`)
        const refreshData = await refreshResponse.json()
        if (refreshData.integration) {
          setIntegration(refreshData.integration)
        }
      } else {
        toast.error(data.message || 'Błąd połączenia z KSeF')
      }
    } catch (error) {
      console.error('Error testing connection:', error)
      toast.error('Błąd komunikacji z serwerem')
    } finally {
      setIsVerifying(false)
    }
  }

  const handleSaveCertificate = async () => {
    if (!activeCompany || !certificateFile) {
      toast.error('Wybierz certyfikat')
      return
    }

    if (!certificateName.trim()) {
      toast.error('Podaj nazwę certyfikatu')
      return
    }

    setIsSaving(true)
    try {
      const formData = new FormData()
      formData.append('company_id', activeCompany.id)
      formData.append('certificate_file', certificateFile)
      if (privateKeyFile) {
        formData.append('private_key_file', privateKeyFile)
      }
      formData.append('certificate_name', certificateName)

      const response = await fetch('/api/integrations/ksef/certificate', {
        method: 'POST',
        body: formData,
      })

      const data = await response.json()

      if (response.ok && data.success) {
        toast.success('Certyfikat zapisany i połączenie testowane')
        setCertificateFile(null)
        setPrivateKeyFile(null)

        // Refresh integration data
        const refreshResponse = await fetch(`/api/integrations/ksef?company_id=${activeCompany.id}`)
        const refreshData = await refreshResponse.json()
        if (refreshData.integration) {
          setIntegration(refreshData.integration)
        }
      } else {
        toast.error(data.message || 'Błąd przy zapisywaniu certyfikatu')
      }
    } catch (error) {
      console.error('Error saving certificate:', error)
      toast.error('Błąd komunikacji z serwerem')
    } finally {
      setIsSaving(false)
    }
  }

  const handleDeleteCertificate = async () => {
    if (!activeCompany || !confirm('Na pewno usunąć certyfikat?')) return

    setIsSaving(true)
    try {
      const response = await fetch('/api/integrations/ksef/certificate', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ company_id: activeCompany.id }),
      })

      const data = await response.json()

      if (response.ok && data.success) {
        toast.success('Certyfikat usunięty')
        setCertificateFile(null)
        setPrivateKeyFile(null)
        setCertificateName('')

        // Refresh integration data
        const refreshResponse = await fetch(`/api/integrations/ksef?company_id=${activeCompany.id}`)
        const refreshData = await refreshResponse.json()
        if (refreshData.integration) {
          setIntegration(refreshData.integration)
        }
      } else {
        toast.error(data.message || 'Błąd przy usuwaniu certyfikatu')
      }
    } catch (error) {
      console.error('Error deleting certificate:', error)
      toast.error('Błąd komunikacji z serwerem')
    } finally {
      setIsSaving(false)
    }
  }

  const handleQuickSync = async (mode: 'new' | '30days' | 'full') => {
    if (!activeCompany) {
      toast.error('Wybierz firmę')
      return
    }

    setIsSyncing(true)
    try {
      const today = new Date()
      let dateFrom: string
      const dateTo = today.toISOString().split('T')[0]

      if (mode === 'new') {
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
        const fiveYearsAgo = new Date(today)
        fiveYearsAgo.setFullYear(fiveYearsAgo.getFullYear() - 5)
        dateFrom = fiveYearsAgo.toISOString().split('T')[0]
      }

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

      if (response.ok && data.success) {
        toast.success(`Pobrano ${data.downloaded_count} faktur, zapisano ${data.created_count}`)
      } else {
        toast.error(data.message || 'Błąd synchronizacji')
      }
    } catch (error) {
      console.error('Error syncing:', error)
      toast.error('Błąd komunikacji z serwerem')
    } finally {
      setIsSyncing(false)
    }
  }

  if (isLoading) {
    return (
      <div className="flex items-center justify-center h-96">
        <Loader2 className="h-8 w-8 animate-spin text-blue-600" />
      </div>
    )
  }

  if (!activeCompany) {
    return (
      <div className="space-y-4">
        <div className="flex items-center gap-2 mb-6">
          <Link href="/integrations" className="text-sm text-muted-foreground hover:text-foreground">
            Integracje
          </Link>
        </div>
        <Alert className="bg-blue-50 border-blue-200">
          <AlertTriangle className="h-4 w-4 text-blue-600" />
          <AlertDescription>Wybierz firmę aby skonfigurować KSeF</AlertDescription>
        </Alert>
      </div>
    )
  }

  const certificateStatusInfo = CERTIFICATE_STATUS_LABELS[integration?.certificate_status || 'not_provided']
  const isCertificateActive = integration?.certificate_status === 'active'
  const canSync = isCertificateActive && integration?.connection_status === 'connected'

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center gap-2 mb-6">
        <Link href="/integrations" className="hover:underline">
          <ArrowLeft className="h-4 w-4 inline mr-2" />
          Integracje
        </Link>
      </div>

      {/* 1. Status Połączenia */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <CheckCircle2 className="h-5 w-5 text-blue-600" />
            Status Połączenia z KSeF
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="grid grid-cols-2 gap-4">
            <div>
              <p className="text-sm text-muted-foreground">Firma</p>
              <p className="font-medium">{activeCompany.name}</p>
            </div>
            <div>
              <p className="text-sm text-muted-foreground">NIP</p>
              <p className="font-medium">{activeCompany.nip}</p>
            </div>
          </div>

          <div className="border-t pt-3 space-y-2">
            <div className="flex justify-between items-center">
              <span className="text-sm text-muted-foreground">Status certyfikatu:</span>
              <Badge variant={isCertificateActive ? 'default' : 'secondary'}>
                <certificateStatusInfo.icon className="h-3 w-3 mr-1" />
                {certificateStatusInfo.label}
              </Badge>
            </div>

            <div className="flex justify-between items-center">
              <span className="text-sm text-muted-foreground">Status połączenia:</span>
              <Badge variant={integration?.connection_status === 'connected' ? 'default' : 'secondary'}>
                {integration?.connection_status === 'connected' ? 'Połączono' : 'Niepołączono'}
              </Badge>
            </div>

            {integration?.certificate_valid_to && (
              <div className="flex justify-between items-center">
                <span className="text-sm text-muted-foreground">Ważny do:</span>
                <span className="text-sm font-medium">
                  {new Date(integration.certificate_valid_to).toLocaleDateString('pl-PL')}
                </span>
              </div>
            )}

            {integration?.last_verified_at && (
              <div className="flex justify-between items-center">
                <span className="text-sm text-muted-foreground">Ostatnia weryfikacja:</span>
                <span className="text-sm font-medium">
                  {new Date(integration.last_verified_at).toLocaleString('pl-PL')}
                </span>
              </div>
            )}

            {integration?.last_sync_at && (
              <div className="flex justify-between items-center">
                <span className="text-sm text-muted-foreground">Ostatnia synchronizacja:</span>
                <span className="text-sm font-medium">
                  {new Date(integration.last_sync_at).toLocaleString('pl-PL')}
                </span>
              </div>
            )}

            {integration?.last_error && (
              <div className="flex justify-between items-start gap-2">
                <span className="text-sm text-muted-foreground">Ostatni błąd:</span>
                <span className="text-sm text-red-600 text-right">{integration.last_error}</span>
              </div>
            )}
          </div>
        </CardContent>
      </Card>

      {/* 2. Jak Uzyskać Certyfikat */}
      <Card>
        <CardHeader>
          <button
            onClick={() => setShowHowTo(!showHowTo)}
            className="flex items-center justify-between w-full hover:opacity-80"
          >
            <CardTitle className="flex items-center gap-2">
              <AlertTriangle className="h-5 w-5 text-amber-600" />
              Jak Uzyskać Certyfikat KSeF
            </CardTitle>
            {showHowTo ? <ChevronUp className="h-5 w-5" /> : <ChevronDown className="h-5 w-5" />}
          </button>
        </CardHeader>

        {showHowTo && (
          <CardContent className="space-y-4 border-t pt-4">
            <div className="text-sm space-y-3">
              <p>
                Aby SuperKsięgowa mogła pobierać i wysyłać faktury z KSeF, właściciel firmy musi wygenerować certyfikat KSeF
                w Aplikacji Podatnika KSeF.
              </p>

              <ol className="list-decimal list-inside space-y-2 text-muted-foreground">
                <li>Zaloguj się do Aplikacji Podatnika KSeF</li>
                <li>Wybierz właściwą firmę / NIP</li>
                <li>Przejdź do sekcji certyfikatów</li>
                <li>Wygeneruj certyfikat wewnętrzny KSeF</li>
                <li>Pobierz certyfikat oraz wymagane dane</li>
                <li>Wróć do SuperKsięgowej i dodaj certyfikat w sekcji poniżej</li>
                <li>Kliknij „Zapisz i testuj połączenie"</li>
              </ol>

              <Button variant="outline" className="w-full mt-4" asChild>
                <a href="https://ap.ksef.mf.gov.pl/web/certyfikatyw/generate-internal-certyfikat" target="_blank">
                  <ExternalLink className="h-4 w-4 mr-2" />
                  Otwórz stronę generowania certyfikatu
                </a>
              </Button>
            </div>
          </CardContent>
        )}
      </Card>

      {/* 3. Certyfikat KSeF */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Upload className="h-5 w-5 text-blue-600" />
            Certyfikat KSeF
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          {integration?.certificate_name && (
            <Alert className="bg-blue-50 border-blue-200">
              <CheckCircle2 className="h-4 w-4 text-blue-600" />
              <AlertDescription>
                Certyfikat <strong>{integration.certificate_name}</strong> jest zapisany
              </AlertDescription>
            </Alert>
          )}

          <div className="space-y-3">
            <div>
              <label className="text-sm font-medium">Nazwa certyfikatu</label>
              <Input
                placeholder="np. Certyfikat KSeF - 2026"
                value={certificateName}
                onChange={(e) => setCertificateName(e.target.value)}
                disabled={isSaving}
              />
            </div>

            <div>
              <label className="text-sm font-medium">Plik certyfikatu (.p12, .pfx, .pem)</label>
              <Input
                type="file"
                accept=".p12,.pfx,.pem"
                onChange={(e) => setCertificateFile(e.target.files?.[0] || null)}
                disabled={isSaving}
              />
            </div>

            <div>
              <label className="text-sm font-medium">Plik klucza prywatnego (jeśli wymagany)</label>
              <Input
                type="file"
                accept=".key,.pem"
                onChange={(e) => setPrivateKeyFile(e.target.files?.[0] || null)}
                disabled={isSaving}
              />
            </div>

            <div className="flex gap-2 pt-2">
              <Button onClick={handleSaveCertificate} disabled={isSaving || !certificateFile} className="flex-1">
                {isSaving ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <Upload className="h-4 w-4 mr-2" />}
                Zapisz i Testuj Połączenie
              </Button>

              {integration?.certificate_name && (
                <Button
                  onClick={handleTestConnection}
                  disabled={isVerifying}
                  variant="outline"
                  className="flex-1"
                >
                  {isVerifying ? (
                    <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                  ) : (
                    <RefreshCw className="h-4 w-4 mr-2" />
                  )}
                  Testuj Ponownie
                </Button>
              )}

              {integration?.certificate_name && (
                <Button onClick={handleDeleteCertificate} disabled={isSaving} variant="destructive">
                  <Trash2 className="h-4 w-4" />
                </Button>
              )}
            </div>

            {!integration?.certificate_name && (
              <p className="text-sm text-muted-foreground">Brak aktywnego certyfikatu KSeF. Dodaj certyfikat aby kontynuować.</p>
            )}
          </div>
        </CardContent>
      </Card>

      {/* 4. Pobieranie Faktur */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Download className="h-5 w-5 text-green-600" />
            Pobieranie Faktur
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          {!isCertificateActive && (
            <Alert className="bg-amber-50 border-amber-200">
              <AlertTriangle className="h-4 w-4 text-amber-600" />
              <AlertDescription>Dodaj aktywny certyfikat aby móc pobierać faktury</AlertDescription>
            </Alert>
          )}

          <div className="flex gap-2 flex-wrap">
            <Button
              onClick={() => handleQuickSync('new')}
              disabled={isSyncing || !canSync}
              variant="default"
            >
              {isSyncing ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <Download className="h-4 w-4 mr-2" />}
              Pobierz Nowe
            </Button>

            <Button
              onClick={() => handleQuickSync('30days')}
              disabled={isSyncing || !canSync}
              variant="outline"
            >
              {isSyncing ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <Download className="h-4 w-4 mr-2" />}
              Ostatnie 30 Dni
            </Button>

            {userRole === 'accountant_admin' || userRole === 'super_admin' ? (
              <Button
                onClick={() => handleQuickSync('full')}
                disabled={isSyncing || !canSync}
                variant="outline"
              >
                {isSyncing ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <Download className="h-4 w-4 mr-2" />}
                Pełne Archiwum
              </Button>
            ) : null}
          </div>
        </CardContent>
      </Card>

      {/* 5. Historia Synchronizacji */}
      <Card>
        <CardHeader>
          <CardTitle>Historia Synchronizacji</CardTitle>
        </CardHeader>
        <CardContent>
          {syncHistory.length === 0 ? (
            <p className="text-sm text-muted-foreground">Brak historii synchronizacji</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b">
                    <th className="text-left py-2 px-2">Data</th>
                    <th className="text-left py-2 px-2">Pobrane</th>
                    <th className="text-left py-2 px-2">Nowe</th>
                    <th className="text-left py-2 px-2">Duplikaty</th>
                    <th className="text-left py-2 px-2">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {syncHistory.map((record) => (
                    <tr key={record.id} className="border-b hover:bg-muted/50">
                      <td className="py-2 px-2 text-muted-foreground">
                        {new Date(record.synced_at).toLocaleString('pl-PL')}
                      </td>
                      <td className="py-2 px-2 font-medium">{record.downloaded_count}</td>
                      <td className="py-2 px-2 font-medium text-green-600">{record.created_count}</td>
                      <td className="py-2 px-2 font-medium text-blue-600">{record.duplicate_count}</td>
                      <td className="py-2 px-2">
                        {record.status === 'success' ? (
                          <Badge variant="default">Sukces</Badge>
                        ) : (
                          <Badge variant="destructive">Błąd</Badge>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  )
}

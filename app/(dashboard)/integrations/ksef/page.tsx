'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import Image from 'next/image'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { useToast } from '@/hooks/use-toast'
import { ArrowLeft, CheckCircle2, AlertCircle, Loader2, Download, RefreshCw } from 'lucide-react'
import { Database } from '@/types/supabase'
import { useApp } from '@/lib/context'

type KsefIntegration = Database['public']['Tables']['ksef_integrations']['Row']

export default function KsefIntegrationPage() {
  const router = useRouter()
  const { toast } = useToast()
  const { activeCompany } = useCompanyStore()

  const [integration, setIntegration] = useState<KsefIntegration | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [isTesting, setIsTesting] = useState(false)
  const [isSyncing, setIsSyncing] = useState(false)
  const [showTokenModal, setShowTokenModal] = useState(false)
  const [tokenValue, setTokenValue] = useState('')

  // Fetch integration on mount
  useEffect(() => {
    if (!activeCompany?.id) return
    fetchIntegration()
  }, [activeCompany?.id])

  const fetchIntegration = async () => {
    if (!activeCompany?.id) return
    setIsLoading(true)
    try {
      const response = await fetch(`/api/integrations/ksef?company_id=${activeCompany.id}`)
      const data = await response.json()
      if (data.integration) {
        setIntegration(data.integration)
      }
    } catch (error) {
      console.error('[v0] Error fetching integration:', error)
    } finally {
      setIsLoading(false)
    }
  }

  const testConnection = async () => {
    if (!activeCompany?.id) return
    setIsTesting(true)
    try {
      const response = await fetch('/api/integrations/ksef/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ company_id: activeCompany.id }),
      })
      const data = await response.json()
      if (data.success) {
        toast.success('Połączenie z KSeF udane!')
        await fetchIntegration()
      } else {
        toast.error(data.message || 'Błąd połączenia z KSeF')
      }
    } catch (error) {
      console.error('[v0] Error testing connection:', error)
      toast.error('Błąd testowania połączenia')
    } finally {
      setIsTesting(false)
    }
  }

  const saveToken = async () => {
    if (!tokenValue.trim()) {
      toast.error('Wpisz token')
      return
    }
    if (!activeCompany?.id) return

    try {
      const response = await fetch('/api/integrations/ksef/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          company_id: activeCompany.id,
          token: tokenValue,
        }),
      })
      const data = await response.json()
      if (data.success) {
        toast.success('Token zapisany!')
        setTokenValue('')
        setShowTokenModal(false)
        await fetchIntegration()
      } else {
        toast.error(data.message || 'Błąd zapisu tokenu')
      }
    } catch (error) {
      console.error('[v0] Error saving token:', error)
      toast.error('Błąd zapisu tokenu')
    }
  }

  const deleteToken = async () => {
    if (!activeCompany?.id) return
    if (!confirm('Usunąć token? Będziesz musiał wygenerować nowy.')) return

    try {
      const response = await fetch('/api/integrations/ksef/token', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ company_id: activeCompany.id }),
      })
      const data = await response.json()
      if (data.success) {
        toast.success('Token usunięty')
        await fetchIntegration()
      } else {
        toast.error(data.message || 'Błąd usunięcia tokenu')
      }
    } catch (error) {
      console.error('[v0] Error deleting token:', error)
      toast.error('Błąd usunięcia tokenu')
    }
  }

  const handleQuickSync = async (mode: 'new' | '30days' | 'full') => {
    if (!activeCompany?.id) return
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
        toast.success(`Pobrano ${data.downloaded_count} faktur, zapisano ${data.created_count} dokumentów`)
        await fetchIntegration()
      } else {
        toast.error(data.message || 'Błąd synchronizacji')
      }
    } catch (error) {
      console.error('[v0] Error syncing:', error)
      toast.error('Błąd synchronizacji')
    } finally {
      setIsSyncing(false)
    }
  }

  if (isLoading) {
    return (
      <div className="flex items-center justify-center h-screen">
        <Loader2 className="h-8 w-8 animate-spin" />
      </div>
    )
  }

  const isConnected = integration?.permission_status === 'granted'
  const hasToken = !!integration?.encrypted_token_reference

  return (
    <div className="min-h-screen bg-background p-6">
      <div className="max-w-4xl mx-auto space-y-6">
        {/* Header */}
        <div className="flex items-center gap-4">
          <Button variant="outline" size="icon" onClick={() => router.back()}>
            <ArrowLeft className="h-4 w-4" />
          </Button>
          <div>
            <h1 className="text-3xl font-bold">Integracja KSeF</h1>
            <p className="text-muted-foreground">{activeCompany?.name}</p>
          </div>
        </div>

        {/* 1. Status Connection */}
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              {isConnected ? (
                <>
                  <CheckCircle2 className="h-5 w-5 text-green-600" />
                  Uprawnienia przyznane
                </>
              ) : (
                <>
                  <AlertCircle className="h-5 w-5 text-orange-600" />
                  Brak uprawnień
                </>
              )}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid grid-cols-2 gap-4">
              <div>
                <p className="text-sm text-muted-foreground">NIP</p>
                <p className="font-medium">{activeCompany?.nip}</p>
              </div>
              <div>
                <p className="text-sm text-muted-foreground">Status uprawnień</p>
                <p className="font-medium">{isConnected ? 'Przyznane' : 'Brak'}</p>
              </div>
              {integration?.permission_verified_at && (
                <div>
                  <p className="text-sm text-muted-foreground">Zweryfikowano</p>
                  <p className="font-medium">{new Date(integration.permission_verified_at).toLocaleDateString('pl-PL')}</p>
                </div>
              )}
              {integration?.last_sync_at && (
                <div>
                  <p className="text-sm text-muted-foreground">Ostatnia synchronizacja</p>
                  <p className="font-medium">{new Date(integration.last_sync_at).toLocaleDateString('pl-PL')}</p>
                </div>
              )}
            </div>
            <div className="flex gap-2">
              <Button onClick={testConnection} disabled={isTesting} variant="outline">
                {isTesting ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <RefreshCw className="h-4 w-4 mr-2" />}
                Testuj połączenie
              </Button>
            </div>
          </CardContent>
        </Card>

        {/* 2. How to Grant Permissions */}
        <Card>
          <CardHeader>
            <CardTitle>Jak przyznać uprawnienia?</CardTitle>
            <CardDescription>Instrukcja krok po kroku w serwisie KSeF</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="bg-blue-50 p-4 rounded-lg space-y-3">
              <div className="flex gap-3">
                <div className="font-bold text-blue-600 min-w-6">1.</div>
                <div className="text-sm">Zaloguj się na <strong>https://ksef.mf.gov.pl</strong> jako właściciel firmy</div>
              </div>
              <div className="flex gap-3">
                <div className="font-bold text-blue-600 min-w-6">2.</div>
                <div className="text-sm">Przejdź do sekcji <strong>Uprawnienia</strong> w lewym menu</div>
              </div>
              <div className="flex gap-3">
                <div className="font-bold text-blue-600 min-w-6">3.</div>
                <div className="text-sm">Kliknij <strong>Nadaj uprawnienie</strong></div>
              </div>
              <div className="flex gap-3">
                <div className="font-bold text-blue-600 min-w-6">4.</div>
                <div className="text-sm">Wybierz <strong>"Podmiotowi do wystawiania i przeglądania faktur"</strong></div>
              </div>
              <div className="flex gap-3">
                <div className="font-bold text-blue-600 min-w-6">5.</div>
                <div className="text-sm">Wpisz NIP: <strong>{activeCompany?.nip}</strong></div>
              </div>
              <div className="flex gap-3">
                <div className="font-bold text-blue-600 min-w-6">6.</div>
                <div className="text-sm">Wpisz nazwę: <strong>{activeCompany?.name}</strong></div>
              </div>
              <div className="flex gap-3">
                <div className="font-bold text-blue-600 min-w-6">7.</div>
                <div className="text-sm">Zaznacz obydwa uprawnienia i kliknij <strong>"Nadaj uprawnienia"</strong></div>
              </div>
              <div className="flex gap-3">
                <div className="font-bold text-blue-600 min-w-6">8.</div>
                <div className="text-sm">Skopiuj wygenerowany token i wklej go poniżej</div>
              </div>
            </div>

            {/* Image Guide */}
            <div className="border rounded-lg overflow-hidden bg-gray-100">
              <div className="relative w-full h-64">
                <Image
                  src="/ksef-permissions-guide.png"
                  alt="KSeF Permissions Guide"
                  fill
                  className="object-contain"
                />
              </div>
            </div>
          </CardContent>
        </Card>

        {/* 3. Token Management */}
        <Card>
          <CardHeader>
            <CardTitle>Token dostępu KSeF</CardTitle>
            <CardDescription>Zarządzaj tokenem autoryzacyjnym</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {hasToken ? (
              <div className="bg-green-50 border border-green-200 rounded-lg p-4">
                <p className="text-sm text-green-700 font-medium">✓ Token jest zapisany i aktywny</p>
                {integration?.token_verified_at && (
                  <p className="text-xs text-green-600 mt-1">Zweryfikowany: {new Date(integration.token_verified_at).toLocaleDateString('pl-PL')}</p>
                )}
              </div>
            ) : (
              <div className="bg-yellow-50 border border-yellow-200 rounded-lg p-4">
                <p className="text-sm text-yellow-700">Brak tokenu - aplikacja nie może pobierać faktur z KSeF</p>
              </div>
            )}
            <div className="flex gap-2">
              <Button onClick={() => setShowTokenModal(true)}>
                {hasToken ? 'Zaktualizuj token' : 'Dodaj token'}
              </Button>
              {hasToken && (
                <Button onClick={deleteToken} variant="destructive">
                  Usuń token
                </Button>
              )}
            </div>
          </CardContent>
        </Card>

        {/* 4. Invoice Download */}
        {isConnected && hasToken && (
          <Card>
            <CardHeader>
              <CardTitle>Pobieranie faktur</CardTitle>
              <CardDescription>Synchronizuj faktury z KSeF</CardDescription>
            </CardHeader>
            <CardContent>
              <div className="space-y-2">
                <Button
                  onClick={() => handleQuickSync('new')}
                  disabled={isSyncing}
                  className="w-full justify-start"
                  variant="outline"
                >
                  {isSyncing ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <Download className="h-4 w-4 mr-2" />}
                  Pobierz nowe faktury
                  {integration?.last_sync_at && (
                    <span className="text-xs text-muted-foreground ml-auto">
                      od: {new Date(integration.last_sync_at).toLocaleDateString('pl-PL')}
                    </span>
                  )}
                </Button>
                <Button
                  onClick={() => handleQuickSync('30days')}
                  disabled={isSyncing}
                  className="w-full justify-start"
                  variant="outline"
                >
                  {isSyncing ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <Download className="h-4 w-4 mr-2" />}
                  Ostatnie 30 dni
                </Button>
              </div>
            </CardContent>
          </Card>
        )}

        {/* Token Modal */}
        <Dialog open={showTokenModal} onOpenChange={setShowTokenModal}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Dodaj token KSeF</DialogTitle>
              <DialogDescription>Skopiuj token z aplikacji KSeF i wklej poniżej</DialogDescription>
            </DialogHeader>
            <div className="space-y-4">
              <div>
                <Label htmlFor="token">Token</Label>
                <Input
                  id="token"
                  placeholder="Wklej token z KSeF..."
                  value={tokenValue}
                  onChange={(e) => setTokenValue(e.target.value)}
                  className="font-mono text-xs"
                />
              </div>
              <div className="flex gap-2">
                <Button onClick={saveToken} className="flex-1">
                  Zapisz token
                </Button>
                <Button onClick={() => setShowTokenModal(false)} variant="outline" className="flex-1">
                  Anuluj
                </Button>
              </div>
            </div>
          </DialogContent>
        </Dialog>
      </div>
    </div>
  )
}

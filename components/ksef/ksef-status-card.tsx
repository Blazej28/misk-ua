'use client'

import { useEffect, useState } from 'react'
import { grantWho } from '@/lib/ksef/grant-target'
import { useGrantPesel } from '@/components/ksef/use-grant-pesel'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Loader2, CheckCircle2, XCircle, Clock, Wifi, WifiOff, RefreshCw, AlertTriangle } from 'lucide-react'

interface KsefIntegration {
  id?: string
  enabled?: boolean
  connection_status?: 'connected' | 'not_connected' | 'not_configured' | 'no_permission' | 'waiting_for_permissions' | 'backend_not_configured' | 'permissions_granted' | 'sync_error' | 'disconnected' | 'test_mode' | 'auth_error'
  can_receive_invoices?: boolean
  can_send_invoices?: boolean
  last_verified_at?: string
  last_error?: string
}

/** Status połączenia KSeF z przyciskiem „Sprawdź połączenie” (strona Integracja KSeF i okno importu faktur). */
export function KsefStatusCard({ companyId, onStatus }: { companyId?: string; onStatus?: (status: string | null) => void }) {
  const grantPesel = useGrantPesel()
  const [integration, setIntegration] = useState<KsefIntegration | null>(null)
  const [loading, setLoading] = useState(true)
  const [checking, setChecking] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [successMessage, setSuccessMessage] = useState<string | null>(null)

  useEffect(() => { 
    fetchStatus()
  }, [companyId])

  async function fetchStatus() {
    setError(null)
    setSuccessMessage(null)
    setLoading(true)
    try {
      const params = companyId ? `?company_id=${companyId}` : ''
      const res = await fetch(`/api/integrations/ksef${params}`)
      const data = await res.json()
      setIntegration(data?.integration ?? null)
      onStatus?.(data?.integration?.connection_status ?? null)
    } catch (error) {
      console.error('[v0] Error fetching KSeF status:', error)
      setIntegration(null)
    } finally {
      setLoading(false)
    }
  }

  async function checkConnection() {
    setChecking(true)
    setError(null)
    setSuccessMessage(null)
    try {
      const res = await fetch('/api/integrations/ksef', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'test_connection', company_id: companyId }),
      })
      const data = await res.json()

      if (data.success) {
        setSuccessMessage(data.message)
      } else {
        setError(data.message || data.error || 'Nieznany błąd')
      }
      // Always refresh status from DB after test
      await fetchStatus()
    } catch (err: any) {
      setError(err.message ?? 'Błąd sieci')
    } finally {
      setChecking(false)
    }
  }

  const isConnected = integration?.connection_status === 'connected'
  const isPending = integration?.connection_status === 'waiting_for_permissions' || integration?.connection_status === 'permissions_granted'
  const isNoPermission = integration?.connection_status === 'no_permission'
  const isError = integration?.connection_status === 'auth_error' || integration?.connection_status === 'sync_error' || integration?.connection_status === 'disconnected'
  const hasIntegration = !!integration?.id

  return (
    <Card className={isConnected ? 'border-green-200' : isError ? 'border-red-200' : 'border-yellow-200'}>
      <CardHeader className="pb-3">
        <div className="flex items-center justify-between">
          <CardTitle className="text-base">Status połączenia KSeF</CardTitle>
          <Button
            variant="outline"
            size="sm"
            onClick={checkConnection}
            disabled={checking || loading}
          >
            {checking ? (
              <><Loader2 className="h-4 w-4 mr-2 animate-spin" />Sprawdzanie...</>
            ) : (
              <><RefreshCw className="h-4 w-4 mr-2" />Sprawdź połączenie</>
            )}
          </Button>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        {loading ? (
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" />
            Sprawdzanie statusu...
          </div>
        ) : (
          <>
            {/* Connection status indicator */}
            <div className="flex items-center gap-3">
              {isConnected ? (
                <>
                  <div className="flex items-center gap-2">
                    <div className="h-3 w-3 rounded-full bg-green-500 animate-pulse" />
                    <Wifi className="h-5 w-5 text-green-600" />
                  </div>
                  <span className="font-medium text-green-700">Połączono</span>
                </>
              ) : isNoPermission ? (
                <>
                  <div className="h-3 w-3 rounded-full bg-orange-500" />
                  <AlertTriangle className="h-5 w-5 text-orange-600" />
                  <span className="font-medium text-orange-700">Certyfikat aktywny — brak uprawnień klienta</span>
                </>
              ) : isPending ? (
                <>
                  <div className="h-3 w-3 rounded-full bg-yellow-500 animate-pulse" />
                  <Clock className="h-5 w-5 text-yellow-600" />
                  <span className="font-medium text-yellow-700">Weryfikacja...</span>
                </>
              ) : isError ? (
                <>
                  <div className="h-3 w-3 rounded-full bg-red-500" />
                  <XCircle className="h-5 w-5 text-red-600" />
                  <span className="font-medium text-red-700">Błąd połączenia</span>
                </>
              ) : (
                <>
                  <div className="h-3 w-3 rounded-full bg-red-500" />
                  <WifiOff className="h-5 w-5 text-red-600" />
                  <span className="font-medium text-red-700">Brak połączenia</span>
                </>
              )}
            </div>

            {/* Success message display */}
            {successMessage && (
              <div className="text-sm text-green-700 bg-green-50 rounded p-3 border border-green-200">
                {successMessage}
              </div>
            )}

            {/* Error message display */}
            {error && (
              <div className="text-sm text-red-600 bg-red-50 rounded p-3 border border-red-200">
                <strong>Błąd:</strong> {error}
              </div>
            )}

            {/* Permissions */}
            <div className="space-y-2">
              <p className="text-sm font-medium text-muted-foreground">Uprawnienia:</p>
              <div className="flex flex-wrap gap-2">
                <div className="flex items-center gap-1.5">
                  {integration?.can_receive_invoices ? (
                    <Badge className="bg-green-100 text-green-800 border-green-200 hover:bg-green-100">
                      <CheckCircle2 className="h-3 w-3 mr-1" />
                      Odbieranie faktur
                    </Badge>
                  ) : (
                    <Badge variant="outline" className="text-gray-500 border-gray-300">
                      <XCircle className="h-3 w-3 mr-1" />
                      Odbieranie faktur
                    </Badge>
                  )}
                </div>
                <div className="flex items-center gap-1.5">
                  {integration?.can_send_invoices ? (
                    <Badge className="bg-green-100 text-green-800 border-green-200 hover:bg-green-100">
                      <CheckCircle2 className="h-3 w-3 mr-1" />
                      Wysyłanie faktur
                    </Badge>
                  ) : (
                    <Badge variant="outline" className="text-gray-500 border-gray-300">
                      <XCircle className="h-3 w-3 mr-1" />
                      Wysyłanie faktur
                    </Badge>
                  )}
                </div>
              </div>
            </div>

            {/* Last verified */}
            {integration?.last_verified_at && (
              <p className="text-xs text-muted-foreground">
                Ostatnia weryfikacja:{' '}
                {new Date(integration.last_verified_at).toLocaleString('pl-PL', {
                  day: '2-digit', month: '2-digit', year: 'numeric',
                  hour: '2-digit', minute: '2-digit'
                })}
              </p>
            )}

            {!error && !successMessage && integration?.last_error && (isError || isNoPermission) && (
              <div className="text-sm text-amber-700 bg-amber-50 rounded p-3 border border-amber-200">
                <strong>Ostatni błąd:</strong> {integration.last_error}
              </div>
            )}

            {isNoPermission && !error && (
              <div className="text-sm text-orange-700 bg-orange-50 rounded p-3 border border-orange-200">
                Klient musi nadać uprawnienia <strong>{grantWho(grantPesel)}</strong> (albo użyć „Połącz z KSeF” w kreatorze) w portalu{' '}
                <a href="https://ap.ksef.mf.gov.pl/web/" target="_blank" rel="noopener noreferrer" className="underline font-semibold">
                  ap.ksef.mf.gov.pl/web
                </a>. Szczegóły w instrukcji poniżej.
              </div>
            )}

            {/* No integration configured */}
            {!hasIntegration && (
              <p className="text-sm text-muted-foreground bg-gray-50 rounded p-3">
                Integracja KSeF nie jest jeszcze skonfigurowana. Nadaj uprawnienia aplikacji zgodnie z instrukcją poniżej.
              </p>
            )}
          </>
        )}
      </CardContent>
    </Card>
  )
}

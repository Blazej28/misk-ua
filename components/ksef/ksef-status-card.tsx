'use client'

import { APP_LOCALE } from '@/lib/country'
import { useEffect, useState } from 'react'
import { Card, CardContent } from '@/components/ui/card'
import { KsefConnectDialog } from '@/components/ksef/ksef-connect-panel'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Loader2, CheckCircle2, XCircle, Clock, Wifi, WifiOff, RefreshCw, AlertTriangle, Plug } from 'lucide-react'

interface KsefIntegration {
  id?: string
  enabled?: boolean
  connection_status?:
    | 'connected'
    | 'not_connected'
    | 'not_configured'
    | 'no_permission'
    | 'waiting_for_permissions'
    | 'backend_not_configured'
    | 'permissions_granted'
    | 'sync_error'
    | 'disconnected'
    | 'test_mode'
    | 'auth_error'
  can_receive_invoices?: boolean
  can_send_invoices?: boolean
  last_verified_at?: string
  last_error?: string
}

/** Status połączenia KSeF z przyciskiem „Sprawdź połączenie” (strona Integracja KSeF i okno importu faktur). */
export function KsefStatusCard({
  companyId,
  companyName,
  nip,
  onStatus,
}: {
  companyId?: string
  companyName?: string
  nip?: string
  onStatus?: (status: string | null) => void
}) {
  const [connectOpen, setConnectOpen] = useState(false)
  const [integration, setIntegration] = useState<KsefIntegration | null>(null)
  const [loading, setLoading] = useState(true)
  const [checking, setChecking] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [successMessage, setSuccessMessage] = useState<string | null>(null)

  useEffect(() => {
    fetchStatus()
    // Token firmy zapisany w innym oknie (np. „Uprawnienia w KSeF”) – odśwież status
    const on = () => fetchStatus()
    window.addEventListener('ksef-connection-changed', on)
    return () => window.removeEventListener('ksef-connection-changed', on)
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
      console.error('Error fetching KSeF status:', error)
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
  const isPending =
    integration?.connection_status === 'waiting_for_permissions' ||
    integration?.connection_status === 'permissions_granted'
  const isNoPermission = integration?.connection_status === 'no_permission'
  const isError =
    integration?.connection_status === 'auth_error' ||
    integration?.connection_status === 'sync_error' ||
    integration?.connection_status === 'disconnected'

  const status = isConnected
    ? { dot: 'bg-green-500', text: 'text-green-700', label: 'Połączono', Icon: Wifi }
    : isNoPermission
      ? { dot: 'bg-orange-500', text: 'text-orange-700', label: 'Brak uprawnień w KSeF', Icon: AlertTriangle }
      : isPending
        ? { dot: 'bg-yellow-500', text: 'text-yellow-700', label: 'Weryfikacja…', Icon: Clock }
        : isError
          ? { dot: 'bg-red-500', text: 'text-red-700', label: 'Błąd połączenia', Icon: XCircle }
          : { dot: 'bg-red-500', text: 'text-red-700', label: 'Brak połączenia', Icon: WifiOff }
  // „Połącz z KSeF” tylko na stronie integracji (gdy znamy nazwę i NIP firmy) i gdy firma nie jest połączona
  const canConnect = !!companyId && !!nip && !loading && !isConnected
  const perm = (ok: boolean | undefined, label: string) => (
    <Badge variant="outline" className={ok ? 'border-green-200 bg-green-50 text-green-800' : 'text-muted-foreground'}>
      {ok ? <CheckCircle2 className="mr-1 h-3 w-3" /> : <XCircle className="mr-1 h-3 w-3" />}
      {label}
    </Badge>
  )

  return (
    <Card className={isConnected ? 'border-green-200' : isError ? 'border-red-200' : 'border-yellow-200'}>
      <CardContent className="space-y-2 p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          {loading ? (
            <div className="flex items-center gap-2 text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" /> Sprawdzanie statusu…
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <span className={`flex items-center gap-2 font-medium ${status.text}`}>
                <span className={`h-2.5 w-2.5 rounded-full ${status.dot}`} />
                <status.Icon className="h-4 w-4" />
                KSeF: {status.label}
              </span>
              {perm(integration?.can_receive_invoices, 'Odbieranie')}
              {perm(integration?.can_send_invoices, 'Wysyłanie')}
              {integration?.last_verified_at && (
                <span className="text-xs text-muted-foreground">
                  sprawdzono{' '}
                  {new Date(integration.last_verified_at).toLocaleString(APP_LOCALE, {
                    day: '2-digit',
                    month: '2-digit',
                    year: 'numeric',
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
                </span>
              )}
            </div>
          )}
          <div className="flex flex-wrap gap-2">
            {canConnect && (
              <Button size="sm" onClick={() => setConnectOpen(true)}>
                <Plug className="mr-2 h-4 w-4" /> Połącz z KSeF
              </Button>
            )}
            <Button variant="outline" size="sm" onClick={checkConnection} disabled={checking || loading}>
              {checking ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <RefreshCw className="mr-2 h-4 w-4" />}
              Sprawdź połączenie
            </Button>
          </div>
        </div>

        {successMessage && (
          <p className="rounded border border-green-200 bg-green-50 px-3 py-2 text-sm text-green-700">
            {successMessage}
          </p>
        )}
        {error && <p className="rounded border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-600">{error}</p>}
        {!loading && !error && !successMessage && integration?.last_error && (isError || isNoPermission) && (
          <p className="rounded border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-700">
            {integration.last_error}
          </p>
        )}
        {!loading && !isConnected && !error && (
          <p className="text-xs text-muted-foreground">
            {canConnect
              ? 'Kliknij „Połącz z KSeF” i zaloguj się jako właściciel (Profil Zaufany, podpis, token albo certyfikat) – aplikacja zapisze token KSeF firmy.'
              : 'Firma łączy się z KSeF własnym tokenem: Integracje → KSeF → „Połącz z KSeF”.'}
          </p>
        )}
      </CardContent>
      {canConnect && (
        <KsefConnectDialog
          open={connectOpen}
          onOpenChange={setConnectOpen}
          companyId={companyId}
          companyName={companyName ?? ''}
          nip={nip ?? ''}
          onConnected={() => {
            fetchStatus()
            window.dispatchEvent(new CustomEvent('ksef-connection-changed'))
          }}
        />
      )}
    </Card>
  )
}

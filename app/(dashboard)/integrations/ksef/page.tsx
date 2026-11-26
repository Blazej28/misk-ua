'use client'

import { KSEF_GRANT_TARGET } from '@/lib/ksef/grant-target'
import { useState, useEffect } from 'react'
import { useApp } from '@/lib/context'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { ArrowLeft, ExternalLink, MessageCircle, Mail, Loader2, CheckCircle2, XCircle, Clock, Wifi, WifiOff, RefreshCw, AlertTriangle } from 'lucide-react'
import { useRouter } from 'next/navigation'
import Image from 'next/image'

interface KsefIntegration {
  id?: string
  enabled?: boolean
  connection_status?: 'connected' | 'not_connected' | 'not_configured' | 'no_permission' | 'waiting_for_permissions' | 'backend_not_configured' | 'permissions_granted' | 'sync_error' | 'disconnected' | 'test_mode' | 'auth_error'
  can_receive_invoices?: boolean
  can_send_invoices?: boolean
  last_verified_at?: string
  last_error?: string
}

function KsefStatusCard({ companyId }: { companyId?: string }) {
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
                Klient musi nadać uprawnienia osobie: <strong>{KSEF_GRANT_TARGET.name}, PESEL {KSEF_GRANT_TARGET.pesel}</strong> w portalu{' '}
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

export default function KsefIntegrationPage() {
  const { activeCompany } = useApp()
  const router = useRouter()

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center gap-4">
        <Button
          variant="ghost"
          size="icon"
          onClick={() => router.back()}
        >
          <ArrowLeft className="h-5 w-5" />
        </Button>
        <div>
          <h1 className="text-3xl font-bold">Integracja KSeF</h1>
          <p className="text-muted-foreground">Krajowy System e-Faktur - Podręcznik konfiguracji</p>
        </div>
      </div>

      {/* Status card with active company */}
      <KsefStatusCard companyId={activeCompany?.id} />

      {/* Section 1: How to Grant Permissions */}
      <Card>
        <CardHeader>
          <CardTitle>Jak nadać uprawnienia aplikacji?</CardTitle>
          <CardDescription>Instrukcja krok po kroku dla portalu KSeF</CardDescription>
        </CardHeader>
        <CardContent className="space-y-6">
          {/* Steps */}
          <div className="bg-gradient-to-br from-blue-50 to-blue-100 border border-blue-200 rounded-lg p-4">
            <h4 className="font-semibold text-blue-900 mb-3">Kroki do wykonania:</h4>
            <ol className="space-y-2 text-sm text-blue-900">
              <li><strong>1.</strong> Zaloguj się do <a href="https://ap.ksef.mf.gov.pl/web/" target="_blank" rel="noopener noreferrer" className="text-blue-600 font-semibold hover:underline">portalu KSeF</a></li>
              <li><strong>2.</strong> Z menu lewego wybierz sekcję <strong>Uprawnienia</strong></li>
              <li><strong>3.</strong> Kliknij przycisk <strong>"Nadaj uprawnienie"</strong></li>
              <li><strong>4.</strong> Uzupełnij formularz zgodnie z przewodnikiem poniżej</li>
              <li><strong>5.</strong> Zaznacz wymagane uprawnienia (wystawiania i przeglądania faktur)</li>
              <li><strong>6.</strong> Kliknij <strong>"Nadaj uprawnienia"</strong> na stronie KSeF</li>
              <li><strong>7.</strong> Uprawnienia zostaną automatycznie zsynchronizowane z aplikacją</li>
            </ol>
          </div>

          {/* Guide Image */}
          <div>
            <p className="text-sm font-medium text-gray-700 mb-3">Tak ma wyglądać wypełniony formularz w KSeF:</p>
            <div className="border rounded-lg overflow-hidden bg-white shadow-sm">
              <Image
                src="/images/ksef-uprawnienia-osoba-pesel.jpg"
                alt="Formularz KSeF: Osobie fizycznej do pracy w KSeF, identyfikator PESEL, imię i nazwisko, zakres uprawnień"
                width={1404}
                height={1093}
                className="w-full h-auto"
                priority
              />
            </div>
          </div>

          {/* Field Instructions */}
          <div className="grid gap-3">
            <div className="border-l-4 border-blue-500 bg-blue-50 p-3 rounded-r">
              <h5 className="font-semibold text-sm text-blue-900">Pole 1: Rodzaj uprawnienia</h5>
              <p className="text-sm text-blue-800">Wybierz <strong>„Osobie fizycznej do pracy w KSeF”</strong>, a w polu „Rodzaj podmiotu uprawnianego” zaznacz <strong>„Osoba fizyczna posługująca się Profilem Zaufanym lub certyfikatem zawierającym identyfikator NIP lub PESEL”</strong></p>
            </div>
            <div className="border-l-4 border-green-500 bg-green-50 p-3 rounded-r">
              <h5 className="font-semibold text-sm text-green-900">Pole 2: Identyfikator</h5>
              <p className="text-sm text-green-800">Zaznacz <strong>PESEL</strong> i wpisz: <strong>{KSEF_GRANT_TARGET.pesel}</strong></p>
            </div>
            <div className="border-l-4 border-purple-500 bg-purple-50 p-3 rounded-r">
              <h5 className="font-semibold text-sm text-purple-900">Pole 3: Imię i Nazwisko</h5>
              <p className="text-sm text-purple-800">Imię: <strong>{KSEF_GRANT_TARGET.firstName}</strong>, Nazwisko: <strong>{KSEF_GRANT_TARGET.lastName}</strong></p>
            </div>
            <div className="border-l-4 border-orange-500 bg-orange-50 p-3 rounded-r">
              <h5 className="font-semibold text-sm text-orange-900">Pole 4: Zakres uprawnień</h5>
              <div className="text-sm text-orange-800 mt-1">
                <p>W sekcji „Zakres uprawnień” zaznacz:</p>
                <ul className="list-disc list-inside ml-2 mt-1">
                  <li>☑ <strong>wystawiania faktur</strong></li>
                  <li>☑ <strong>przeglądania faktur</strong></li>
                </ul>
              </div>
            </div>
          </div>

          {/* Common mistakes */}
          <div className="border border-red-200 bg-red-50 rounded-lg p-4">
            <h4 className="font-semibold text-red-900 mb-2">Nadal „brak uprawnień”? Sprawdź najczęstsze błędy</h4>
            <ul className="list-disc list-inside space-y-1 text-sm text-red-900">
              <li>Uprawnienie nadano w kontekście <strong>NIP firmy</strong>, a nie z prywatnego konta (PESEL) ani z innej działalności wspólnika. Po zalogowaniu wybierz kontekst z NIP-em firmy, którą obsługujemy.</li>
              <li>Spółki (jawne, z o.o. itd.) mogą wejść w kontekst firmy dopiero po złożeniu w urzędzie skarbowym formularza <strong>ZAW-FA</strong> albo przez osobę, której firma nadała uprawnienie do zarządzania uprawnieniami.</li>
              <li>Uprawnienie nadano <strong>osobie</strong> z identyfikatorem <strong>PESEL {KSEF_GRANT_TARGET.pesel}</strong>. Uprawnienie nadane na NIP biura nie zadziała.</li>
              <li>Zaznaczono <strong>przeglądanie faktur</strong> (bez niego nie pobierzemy faktur).</li>
              <li>Nadano w portalu produkcyjnym <strong>ap.ksef.mf.gov.pl</strong>, a nie w wersji testowej lub demo.</li>
            </ul>
          </div>
        </CardContent>
      </Card>

      {/* Section 3: Help & Support */}
      <Card className="border-amber-200 bg-amber-50">
        <CardHeader className="bg-white border-b">
          <CardTitle>Potrzebujesz pomocy?</CardTitle>
          <CardDescription>Masz pytania dotyczące integracji KSeF?</CardDescription>
        </CardHeader>
        <CardContent className="pt-6">
          <div className="text-center space-y-6">
            <p className="text-sm text-gray-700">
              Skontaktuj się bezpośrednio ze swoją księgową. Odpowie na wszystkie Twoje pytania i pomoże w konfiguracji integracji KSeF.
            </p>
            
            <div className="flex flex-col gap-3">
              <Button asChild className="w-full bg-blue-600 hover:bg-blue-700">
                <a href="https://wa.me/" target="_blank" rel="noopener noreferrer">
                  <MessageCircle className="h-4 w-4 mr-2" />
                  Napisz na WhatsApp
                </a>
              </Button>
              <Button asChild className="w-full bg-green-600 hover:bg-green-700">
                <a href="/client/messages" className="flex items-center justify-center">
                  <Mail className="h-4 w-4 mr-2" />
                  Otwórz chat
                </a>
              </Button>
            </div>

            <p className="text-xs text-gray-600">
              Średni czas odpowiedzi: poniżej 2 godzin
            </p>
          </div>
        </CardContent>
      </Card>
    </div>
  )
}

'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import Image from 'next/image'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { useToast } from '@/hooks/use-toast'
import { ArrowLeft, CheckCircle2, AlertCircle, Loader2, ExternalLink } from 'lucide-react'
import { Database } from '@/types/supabase'
import { useApp } from '@/lib/context'

type KsefIntegration = Database['public']['Tables']['ksef_integrations']['Row']

export default function KsefIntegrationPage() {
  const router = useRouter()
  const { toast } = useToast()
  const { activeCompany } = useApp()

  const [integration, setIntegration] = useState<KsefIntegration | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [showGuide, setShowGuide] = useState(false)

  useEffect(() => {
    console.log('[v0] KSeF page mount, activeCompany:', activeCompany?.id)
    if (!activeCompany?.id) {
      console.log('[v0] No activeCompany, setting loading to false')
      setIsLoading(false)
      return
    }
    console.log('[v0] Fetching integration for company:', activeCompany.id)
    fetchIntegration()
  }, [activeCompany?.id])

  const fetchIntegration = async () => {
    console.log('[v0] fetchIntegration called')
    if (!activeCompany?.id) {
      console.log('[v0] No activeCompany in fetch, returning')
      return
    }
    setIsLoading(true)
    try {
      console.log('[v0] Fetching from API:', `/api/integrations/ksef?company_id=${activeCompany.id}`)
      const response = await fetch(`/api/integrations/ksef?company_id=${activeCompany.id}`)
      console.log('[v0] API response status:', response.status)
      const data = await response.json()
      console.log('[v0] API response data:', data)
      if (data.integration) {
        console.log('[v0] Setting integration:', data.integration)
        setIntegration(data.integration)
      }
    } catch (error) {
      console.error('[v0] Error fetching integration:', error)
    } finally {
      console.log('[v0] Setting loading to false')
      setIsLoading(false)
    }
  }

  const getStatusColor = (status: string) => {
    return status === 'connected' ? 'text-green-600' : 'text-orange-600'
  }

  const getStatusText = (status: string) => {
    return status === 'connected' ? 'Połączono' : 'Nie połączono'
  }

  if (isLoading) {
    return (
      <div className="flex items-center justify-center min-h-screen">
        <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
      </div>
    )
  }

  if (!activeCompany?.id) {
    return (
      <div className="space-y-6">
        <div className="flex items-center gap-4">
          <Button
            variant="ghost"
            size="icon"
            onClick={() => router.back()}
          >
            <ArrowLeft className="h-5 w-5" />
          </Button>
          <h1 className="text-3xl font-bold">Integracja KSeF</h1>
        </div>
        <Card>
          <CardContent className="pt-6">
            <p className="text-muted-foreground">Wybierz firmę aby przejść do integracji KSeF</p>
          </CardContent>
        </Card>
      </div>
    )
  }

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
          <p className="text-muted-foreground">{activeCompany?.name}</p>
        </div>
      </div>

      {/* Section 1: Status */}
      <Card>
        <CardHeader>
          <CardTitle>Status Połączenia z KSeF</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid grid-cols-2 gap-4">
            <div>
              <p className="text-sm text-muted-foreground">Status</p>
              <div className={`flex items-center gap-2 ${getStatusColor(integration?.connection_status || 'not_connected')}`}>
                <CheckCircle2 className="h-5 w-5" />
                <span className="font-medium">{getStatusText(integration?.connection_status || 'not_connected')}</span>
              </div>
            </div>
            <div>
              <p className="text-sm text-muted-foreground">NIP</p>
              <p className="font-mono text-lg">{integration?.nip || activeCompany?.nip || '-'}</p>
            </div>
            {integration?.permission_granted_at && (
              <div>
                <p className="text-sm text-muted-foreground">Uprawnienia nadane</p>
                <p className="text-sm">{new Date(integration.permission_granted_at).toLocaleString('pl-PL')}</p>
              </div>
            )}
            {integration?.last_sync_at && (
              <div>
                <p className="text-sm text-muted-foreground">Ostatnia synchronizacja</p>
                <p className="text-sm">{new Date(integration.last_sync_at).toLocaleString('pl-PL')}</p>
              </div>
            )}
          </div>
        </CardContent>
      </Card>

      {/* Section 2: Guide */}
      <Card>
        <CardHeader>
          <div className="flex items-center justify-between">
            <div>
              <CardTitle>Jak nadać uprawnienia aplikacji?</CardTitle>
              <CardDescription>Instrukcja krok po kroku dla portalu KSeF</CardDescription>
            </div>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setShowGuide(!showGuide)}
            >
              {showGuide ? 'Ukryj' : 'Pokaż'}
            </Button>
          </div>
        </CardHeader>
        {showGuide && (
          <CardContent className="space-y-4">
            <div className="bg-blue-50 border border-blue-200 rounded-lg p-4">
              <h4 className="font-semibold text-blue-900 mb-3">Kroki do wykonania:</h4>
              <ol className="space-y-2 text-sm text-blue-900">
                <li>1. Zaloguj się do <a href="https://ksef.mf.gov.pl" target="_blank" rel="noopener noreferrer" className="font-semibold hover:underline">portalu KSeF</a></li>
                <li>2. Z menu lewego wybierz <strong>Uprawnienia</strong></li>
                <li>3. Kliknij <strong>"Nadaj uprawnienie"</strong></li>
                <li>4. Wypełnij formularz zgodnie z poniższym przewodnikiem</li>
                <li>5. Kliknij przycisk <strong>"Nadaj uprawnienia"</strong> na portalu KSeF</li>
                <li>6. Uprawnienia zostaną zsynchronizowane z tą aplikacją</li>
              </ol>
            </div>

            {/* Guide Image */}
            <div className="border rounded-lg overflow-hidden bg-gray-50">
              <Image
                src="/ksef-permissions-guide.png"
                alt="Przewodnik nadawania uprawnień w KSeF"
                width={1200}
                height={800}
                className="w-full h-auto"
                priority
              />
            </div>

            {/* Instructions for each field */}
            <div className="space-y-3 bg-gray-50 p-4 rounded-lg">
              <div>
                <h5 className="font-semibold text-sm">1. Rodzaj uprawnień</h5>
                <p className="text-sm text-muted-foreground">Wybierz "Podmiotowi do wystawiania i przeglądania faktur"</p>
              </div>
              <div>
                <h5 className="font-semibold text-sm">2. NIP</h5>
                <p className="text-sm text-muted-foreground">Wpisz NIP firmy: <span className="font-mono">{activeCompany?.nip}</span></p>
              </div>
              <div>
                <h5 className="font-semibold text-sm">3. Pełna nazwa</h5>
                <p className="text-sm text-muted-foreground">Wpisz nazwę firmy: <span className="font-mono">{activeCompany?.name}</span></p>
              </div>
              <div>
                <h5 className="font-semibold text-sm">4. Uprawnienia</h5>
                <p className="text-sm text-muted-foreground">Zaznacz: <strong>wystawiania faktur</strong> i <strong>przeglądania faktur</strong></p>
              </div>
            </div>
          </CardContent>
        )}
      </Card>

      {/* Section 3: Status Info */}
      <Card>
        <CardHeader>
          <CardTitle>Informacja o statusie</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          {integration?.connection_status === 'connected' ? (
            <div className="flex gap-3 p-3 bg-green-50 border border-green-200 rounded-lg">
              <CheckCircle2 className="h-5 w-5 text-green-600 flex-shrink-0 mt-0.5" />
              <div>
                <p className="font-medium text-green-900">Uprawnienia są aktywne</p>
                <p className="text-sm text-green-800">Aplikacja może pobierać faktury z KSeF</p>
              </div>
            </div>
          ) : (
            <div className="flex gap-3 p-3 bg-orange-50 border border-orange-200 rounded-lg">
              <AlertCircle className="h-5 w-5 text-orange-600 flex-shrink-0 mt-0.5" />
              <div>
                <p className="font-medium text-orange-900">Uprawnienia nie przyznane</p>
                <p className="text-sm text-orange-800">Postępuj zgodnie z instrukcją powyżej aby nadać uprawnienia</p>
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Section 4: Help */}
      <Card>
        <CardHeader>
          <CardTitle>Potrzebujesz pomocy?</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2">
          <p className="text-sm text-muted-foreground">
            Jeśli masz problemy z nadawaniem uprawnień, sprawdź:
          </p>
          <ul className="space-y-1 text-sm">
            <li>• Czy jesteś zalogowany do portalu KSeF?</li>
            <li>• Czy NIP jest wpisany bez spacji i myślników (np. 7712928529)?</li>
            <li>• Czy nazwa firmy jest wpisana poprawnie?</li>
            <li>• Czy masz wymagane uprawnienia administratora w KSeF?</li>
          </ul>
          <Button variant="outline" className="w-full mt-4" asChild>
            <a href="https://ksef.mf.gov.pl/help" target="_blank" rel="noopener noreferrer">
              <ExternalLink className="h-4 w-4 mr-2" />
              Dokumentacja KSeF
            </a>
          </Button>
        </CardContent>
      </Card>
    </div>
  )
}

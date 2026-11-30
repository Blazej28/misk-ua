'use client'

import { useState, useEffect } from 'react'
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { MessageSquare, FileText, Settings, ExternalLink, CheckCircle2, XCircle, AlertCircle, Clock, Plus } from 'lucide-react'
import Link from 'next/link'
import { useApp } from '@/lib/context'
import { IntegrationRequestModal } from '@/components/IntegrationRequestModal'
import { InstallAppCard } from '@/components/pwa/install-app-card'

type IntegrationStatus = 'connected' | 'disconnected' | 'error' | 'coming_soon'

interface Integration {
  id: string
  name: string
  description: string
  icon: React.ReactNode
  status: IntegrationStatus
  configUrl: string
  docsUrl?: string
}

const statusConfig: Record<IntegrationStatus, { label: string; badgeClass: string; icon: React.ReactNode }> = {
  connected: { 
    label: 'Polaczono', 
    badgeClass: 'bg-green-100 text-green-700',
    icon: <CheckCircle2 className="h-3 w-3 text-green-700" />
  },
  disconnected: { 
    label: 'Niepolaczono', 
    badgeClass: 'bg-red-100 text-red-700',
    icon: <XCircle className="h-3 w-3 text-red-700" />
  },
  error: { 
    label: 'Blad', 
    badgeClass: 'bg-red-100 text-red-700',
    icon: <AlertCircle className="h-3 w-3 text-red-700" />
  },
  coming_soon: { 
    label: 'W przygotowaniu', 
    badgeClass: 'bg-amber-100 text-amber-700',
    icon: <Clock className="h-3 w-3 text-amber-700" />
  },
}

export default function IntegrationsPage() {
  const { activeCompany, viewMode, currentUser } = useApp()
  const [ksefStatus, setKsefStatus] = useState<IntegrationStatus>('disconnected')
  const [loading, setLoading] = useState(true)
  const [waStatus, setWaStatus] = useState<IntegrationStatus>('disconnected')
  const [waInfo, setWaInfo] = useState<{ displayNumber?: string | null; lastMessageAt?: string | null; reason?: string } | null>(null)

  // Status WhatsApp sprawdzany automatycznie: konfiguracja Meta + test numeru w Meta (po stronie serwera)
  useEffect(() => {
    if (!activeCompany) return
    let cancelled = false
    fetch(`/api/whatsapp/status?company_id=${activeCompany.id}`)
      .then(r => r.json())
      .then(d => {
        if (cancelled) return
        setWaStatus(d.status === 'connected' ? 'connected' : d.status === 'error' ? 'error' : 'disconnected')
        setWaInfo(d)
      })
      .catch(() => { if (!cancelled) setWaStatus('error') })
    return () => { cancelled = true }
  }, [activeCompany])
  
  useEffect(() => {
    if (!activeCompany) {
      setLoading(false)
      return
    }
    
    // Fetch KSeF integration status
    async function fetchKsefStatus() {
      try {
        const response = await fetch(`/api/integrations/ksef?company_id=${activeCompany.id}`)
        const data = await response.json()
        
        if (data.integration) {
          // Check connection_status field, not just existence
          if (data.integration.connection_status === 'connected') {
            setKsefStatus('connected')
          } else if (['error', 'auth_error', 'sync_error', 'no_permission'].includes(data.integration.connection_status)) {
            setKsefStatus('error')
          } else {
            setKsefStatus('disconnected')
          }
        } else {
          setKsefStatus('disconnected')
        }
      } catch (error) {
        console.error('Failed to fetch KSeF status:', error)
        setKsefStatus('disconnected')
      } finally {
        setLoading(false)
      }
    }
    
    fetchKsefStatus()
  }, [activeCompany])
  
  let integrations: Integration[] = [
    {
      id: 'whatsapp',
      name: 'WhatsApp Business',
      description: 'Automatyczna komunikacja z klientami przez WhatsApp. Odbieraj dokumenty, odpowiadaj na pytania i wysylaj powiadomienia.'
        + (waStatus === 'connected' && waInfo?.displayNumber ? ` Numer MiSKI: ${waInfo.displayNumber}.` : '')
        + (waInfo?.lastMessageAt ? ` Ostatnia wiadomosc: ${new Date(waInfo.lastMessageAt).toLocaleString('pl-PL', { dateStyle: 'short', timeStyle: 'short' })}.` : '')
        + (waStatus === 'error' ? ' Meta nie potwierdzila polaczenia - sprawdz konfiguracje.' : ''),
      icon: <MessageSquare className="h-8 w-8 text-green-600" />,
      status: waStatus,
      configUrl: '/settings/whatsapp',
      docsUrl: '/settings/whatsapp',
    },
    {
      id: 'ksef',
      name: 'KSeF',
      description: 'Integracja z Krajowym Systemem e-Faktur. Umozliwia pobieranie faktur kosztowych i wysylanie faktur sprzedazowych.',
      icon: <FileText className="h-8 w-8 text-blue-600" />,
      status: ksefStatus,
      configUrl: '/integrations/ksef',
    },
  ]

  if (!activeCompany) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[400px] text-center">
        <Settings className="h-12 w-12 text-muted-foreground mb-4" />
        <h2 className="text-xl font-semibold mb-2">Wybierz firme</h2>
        <p className="text-muted-foreground">
          Aby zarzadzac integracjami, najpierw wybierz firme z listy.
        </p>
      </div>
    )
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Integracje</h1>
        <p className="text-muted-foreground">
          Zarzadzaj polaczeniami z zewnetrznymi systemami dla firmy {activeCompany.name}
        </p>
      </div>

      {/* Integrations Grid */}
      <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
        {integrations.map((integration) => {
          const statusInfo = statusConfig[integration.status]
          
          return (
            <Card key={integration.id} className="flex flex-col">
              <CardHeader>
                <div className="flex items-start justify-between">
                  <div className="flex items-center gap-3">
                    {integration.icon}
                    <div>
                      <CardTitle className="text-lg">{integration.name}</CardTitle>
                    </div>
                  </div>
                  <Badge className={`flex items-center gap-1 ${statusInfo.badgeClass}`}>
                    {statusInfo.icon}
                    {statusInfo.label}
                  </Badge>
                </div>
              </CardHeader>
              <CardContent className="flex-1">
                <CardDescription className="text-sm leading-relaxed">
                  {integration.description}
                </CardDescription>
              </CardContent>
              <CardFooter className="flex gap-2 pt-4 border-t">
                <Button asChild className="flex-1">
                  <Link href={integration.configUrl}>
                    <Settings className="h-4 w-4 mr-2" />
                    Konfiguruj
                  </Link>
                </Button>
                {integration.docsUrl && (
                  <Button variant="outline" size="icon" asChild>
                    <Link href={integration.docsUrl}>
                      <ExternalLink className="h-4 w-4" />
                    </Link>
                  </Button>
                )}
              </CardFooter>
            </Card>
          )
        })}
        <InstallAppCard />
      </div>

      {/* Info Section */}
      <Card className="bg-muted/50">
        <CardHeader>
          <CardTitle className="text-base">Potrzebujesz innej integracji?</CardTitle>
        </CardHeader>
        <CardContent>
          <p className="text-sm text-muted-foreground mb-4">
            Pracujemy nad nowymi integracjami. Jeśli potrzebujesz połączenia z innym systemem,
            powiedz nam o tym - chętnie poznamy Twoje potrzeby i będziemy pracować nad wdrożeniem.
          </p>
          <IntegrationRequestModal 
            companyId={activeCompany.id}
            trigger={
              <Button className="w-full sm:w-auto">
                <Plus className="h-4 w-4 mr-2" />
                Zgłoś potrzebę integracji
              </Button>
            }
          />
        </CardContent>
      </Card>
    </div>
  )
}

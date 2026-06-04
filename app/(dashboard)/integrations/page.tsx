'use client'

import { useState, useEffect } from 'react'
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { MessageSquare, FileText, Settings, ExternalLink, CheckCircle2, XCircle, AlertCircle, Clock, Plus } from 'lucide-react'
import Link from 'next/link'
import { useApp } from '@/lib/context'
import { IntegrationRequestModal } from '@/components/integration-request-modal'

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

const statusConfig: Record<IntegrationStatus, { label: string; variant: 'default' | 'secondary' | 'destructive' | 'outline'; icon: React.ReactNode }> = {
  connected: { 
    label: 'Polaczono', 
    variant: 'default',
    icon: <CheckCircle2 className="h-3 w-3" />
  },
  disconnected: { 
    label: 'Niepolaczono', 
    variant: 'secondary',
    icon: <XCircle className="h-3 w-3" />
  },
  error: { 
    label: 'Blad', 
    variant: 'destructive',
    icon: <AlertCircle className="h-3 w-3" />
  },
  coming_soon: { 
    label: 'W przygotowaniu', 
    variant: 'outline',
    icon: <Clock className="h-3 w-3" />
  },
}

export default function IntegrationsPage() {
  const { activeCompany, viewMode } = useApp()
  const [ksefStatus, setKsefStatus] = useState<IntegrationStatus>('disconnected')
  const [loading, setLoading] = useState(true)
  const [requestModalOpen, setRequestModalOpen] = useState(false)
  const [userEmail, setUserEmail] = useState('')
  const [userName, setUserName] = useState('')
  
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
          setKsefStatus('connected')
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
  
  // Pobierz dane użytkownika z localStorage (jeśli dostępne)
  useEffect(() => {
    const userEmailFromStorage = localStorage.getItem('userEmail')
    const userNameFromStorage = localStorage.getItem('userName')
    if (userEmailFromStorage) setUserEmail(userEmailFromStorage)
    if (userNameFromStorage) setUserName(userNameFromStorage)
  }, [])
  
  // W przyszlosci status bedzie pobierany z bazy danych
  let integrations: Integration[] = [
    {
      id: 'whatsapp',
      name: 'WhatsApp Business',
      description: 'Automatyczna komunikacja z klientami przez WhatsApp. Odbieraj dokumenty, odpowiadaj na pytania i wysylaj powiadomienia.',
      icon: <MessageSquare className="h-8 w-8 text-green-600" />,
      status: 'disconnected', // W przyszlosci pobierane z bazy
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
                  <Badge variant={statusInfo.variant} className="flex items-center gap-1">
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
          <Button onClick={() => setRequestModalOpen(true)} className="w-full sm:w-auto">
            <Plus className="h-4 w-4 mr-2" />
            Zgłoś potrzebę integracji
          </Button>
        </CardContent>
      </Card>

      {/* Integration Request Modal */}
      {activeCompany && (
        <IntegrationRequestModal
          open={requestModalOpen}
          onOpenChange={setRequestModalOpen}
          companyId={activeCompany.id}
          userEmail={userEmail}
          userName={userName}
        />
      )}
    </div>
  )
}

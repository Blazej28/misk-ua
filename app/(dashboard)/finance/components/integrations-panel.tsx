// Integrations Panel Component
// /app/(dashboard)/finance/components/integrations-panel.tsx

'use client'

import { Card } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { AlertCircle, CheckCircle2, Clock, Zap } from 'lucide-react'

interface IntegrationsPanelProps {
  companyId: string
}

interface Integration {
  id: string
  provider: 'google_ads' | 'meta_ads' | 'linkedin_ads' | 'tiktok_ads'
  name: string
  status: 'connected' | 'disconnected' | 'error' | 'syncing'
  lastSynced?: Date
  icon: string
}

export function IntegrationsPanel({ companyId }: IntegrationsPanelProps) {
  // Mock integrations - will be replaced with real data
  const integrations: Integration[] = [
    {
      id: '1',
      provider: 'google_ads',
      name: 'Google Ads',
      status: 'connected',
      lastSynced: new Date(Date.now() - 2 * 60 * 60 * 1000), // 2 hours ago
      icon: '🔍',
    },
    {
      id: '2',
      provider: 'meta_ads',
      name: 'Meta Ads (Facebook/Instagram)',
      status: 'disconnected',
      icon: 'f',
    },
    {
      id: '3',
      provider: 'linkedin_ads',
      name: 'LinkedIn Ads',
      status: 'syncing',
      icon: 'in',
    },
    {
      id: '4',
      provider: 'tiktok_ads',
      name: 'TikTok Ads',
      status: 'error',
      icon: '♪',
    },
  ]

  const getStatusColor = (status: string) => {
    switch (status) {
      case 'connected':
        return 'bg-green-50 dark:bg-green-950 border-green-200 dark:border-green-800'
      case 'syncing':
        return 'bg-blue-50 dark:bg-blue-950 border-blue-200 dark:border-blue-800'
      case 'error':
        return 'bg-red-50 dark:bg-red-950 border-red-200 dark:border-red-800'
      case 'disconnected':
        return 'bg-gray-50 dark:bg-gray-950 border-gray-200 dark:border-gray-800'
      default:
        return ''
    }
  }

  const getStatusIcon = (status: string) => {
    switch (status) {
      case 'connected':
        return <CheckCircle2 className="w-5 h-5 text-green-600 dark:text-green-400" />
      case 'syncing':
        return <Clock className="w-5 h-5 text-blue-600 dark:text-blue-400 animate-spin" />
      case 'error':
        return <AlertCircle className="w-5 h-5 text-red-600 dark:text-red-400" />
      default:
        return <AlertCircle className="w-5 h-5 text-gray-600 dark:text-gray-400" />
    }
  }

  const getStatusLabel = (status: string) => {
    switch (status) {
      case 'connected':
        return 'Połączono'
      case 'syncing':
        return 'Synchronizowanie...'
      case 'error':
        return 'Błąd'
      case 'disconnected':
        return 'Rozłączono'
      default:
        return status
    }
  }

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {integrations.map((integration) => (
          <Card key={integration.id} className={`p-4 border-2 ${getStatusColor(integration.status)}`}>
            <div className="flex items-start justify-between">
              <div className="flex-1">
                <div className="flex items-center gap-3 mb-2">
                  <span className="text-2xl">{integration.icon}</span>
                  <div>
                    <h4 className="font-semibold text-foreground">{integration.name}</h4>
                    <div className="flex items-center gap-2 mt-1">
                      {getStatusIcon(integration.status)}
                      <span className="text-sm text-muted-foreground">{getStatusLabel(integration.status)}</span>
                    </div>
                  </div>
                </div>

                {integration.lastSynced && (
                  <p className="text-xs text-muted-foreground mt-2">
                    Ostatnia synchronizacja: {integration.lastSynced.toLocaleString('pl-PL')}
                  </p>
                )}
              </div>

              <div className="flex gap-2">
                {integration.status === 'connected' ? (
                  <>
                    <Button variant="outline" size="sm">
                      Ustawienia
                    </Button>
                    <Button variant="ghost" size="sm" className="text-red-600 hover:text-red-700">
                      Rozłącz
                    </Button>
                  </>
                ) : (
                  <Button size="sm" className="gap-2">
                    <Zap className="w-4 h-4" />
                    Połącz
                  </Button>
                )}
              </div>
            </div>
          </Card>
        ))}
      </div>

      <Card className="p-4 bg-blue-50 dark:bg-blue-950 border-blue-200 dark:border-blue-800">
        <h4 className="font-semibold text-blue-900 dark:text-blue-100 mb-2">💡 Wskazówka</h4>
        <p className="text-sm text-blue-800 dark:text-blue-200">
          Połącz swoje konta Google Ads, Meta, LinkedIn i TikTok aby automatycznie śledzić wydatki na reklamy i przychody z kampanii.
        </p>
      </Card>
    </div>
  )
}

'use client'

import { APP_LOCALE } from '@/lib/country'
import { useState, useEffect } from 'react'
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import {
  MessageSquare,
  FileText,
  Settings,
  ExternalLink,
  CheckCircle2,
  XCircle,
  AlertCircle,
  Clock,
  Plus,
  ShoppingBag,
  Landmark,
  CalendarDays,
} from 'lucide-react'
import Link from 'next/link'
import { CC_T } from '@/lib/client-comm/texts'
import { KSEF_ENABLED } from '@/lib/country/ua/pl-only'
import { CLIENT_COMM_ENABLED } from '@/lib/client-comm/enabled'
import { useApp } from '@/lib/context'
import { IntegrationRequestModal } from '@/components/IntegrationRequestModal'
import { InstallAppCard } from '@/components/pwa/install-app-card'
import { GT } from '@/lib/gcal/texts'

type IntegrationStatus = 'connected' | 'partial' | 'disconnected' | 'error' | 'coming_soon' | 'file_import'

interface Integration {
  id: string
  name: string
  description: string
  icon: React.ReactNode
  status: IntegrationStatus
  configUrl: string
  docsUrl?: string
  actionLabel?: string
}

const statusConfig: Record<IntegrationStatus, { label: string; badgeClass: string; icon: React.ReactNode }> = {
  connected: {
    label: 'Połączono',
    badgeClass: 'bg-green-100 text-green-700',
    icon: <CheckCircle2 className="h-3 w-3 text-green-700" />,
  },
  partial: {
    label: 'Połączono – część danych',
    badgeClass: 'bg-amber-100 text-amber-800',
    icon: <AlertCircle className="h-3 w-3 text-amber-700" />,
  },
  disconnected: {
    label: 'Niepołączono',
    badgeClass: 'bg-red-100 text-red-700',
    icon: <XCircle className="h-3 w-3 text-red-700" />,
  },
  error: {
    label: 'Błąd',
    badgeClass: 'bg-red-100 text-red-700',
    icon: <AlertCircle className="h-3 w-3 text-red-700" />,
  },
  file_import: {
    label: 'Import z pliku',
    badgeClass: 'bg-slate-100 text-slate-700',
    icon: <FileText className="h-3 w-3 text-slate-700" />,
  },
  coming_soon: {
    label: 'W przygotowaniu',
    badgeClass: 'bg-amber-100 text-amber-700',
    icon: <Clock className="h-3 w-3 text-amber-700" />,
  },
}

export default function IntegrationsPage() {
  const { activeCompany, viewMode, currentUser } = useApp()
  const [ksefStatus, setKsefStatus] = useState<IntegrationStatus>('disconnected')
  const [loading, setLoading] = useState(true)
  const [waStatus, setWaStatus] = useState<IntegrationStatus>('disconnected')
  const [clientCommStatus, setClientCommStatus] = useState<IntegrationStatus>('disconnected')
  // WhatsApp i SMS firmy do JEJ klientów: „Połączono”, gdy numer firmy (własny albo od MiSK) jest aktywny
  useEffect(() => {
    if (!activeCompany || !CLIENT_COMM_ENABLED) return
    let cancelled = false
    fetch(`/api/client-comm/settings?company_id=${activeCompany.id}`)
      .then(r => (r.ok ? r.json() : null))
      .then(d => {
        if (cancelled || !d) return
        const chs = [d.channels?.whatsapp, d.channels?.sms].filter(Boolean) as { mode: string; status: string }[]
        setClientCommStatus(chs.some(c => c.mode !== 'manual' && c.status === 'active') ? 'connected' : 'disconnected')
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [activeCompany])
  const [waInfo, setWaInfo] = useState<{
    displayNumber?: string | null
    lastMessageAt?: string | null
    reason?: string
  } | null>(null)
  const [shopStatus, setShopStatus] = useState<IntegrationStatus>('disconnected')
  const [gcalStatus, setGcalStatus] = useState<IntegrationStatus>('disconnected')
  // Kalendarz Google: połączenie osoby (nie firmy) – „Połączono” albo „Błąd”, gdy Google cofnął zgodę
  useEffect(() => {
    let cancelled = false
    fetch('/api/kalendarz-google?light=1')
      .then(r => (r.ok ? r.json() : null))
      .then(d => {
        if (cancelled || !d) return
        setGcalStatus(d.connected ? (d.error ? 'error' : 'connected') : 'disconnected')
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [])

  // Продаж через інтернет: «Підключено», коли є підключення Prom.ua / Rozetka / PayPal (помилка останнього завантаження = «Помилка»)
  useEffect(() => {
    if (!activeCompany) return
    let cancelled = false
    fetch(`/api/ecommerce/connections?companyId=${activeCompany.id}`)
      .then(r => (r.ok ? r.json() : null))
      .then(d => {
        if (cancelled || !d) return
        const list = (d.connections ?? []) as { last_error: string | null; partial?: boolean }[]
        // Brak dostępu tylko do części danych (np. zamówień) to nie awaria połączenia – żółty znaczek zamiast czerwonego
        setShopStatus(
          list.some(c => c.last_error && !c.partial)
            ? 'error'
            : list.some(c => c.partial)
              ? 'partial'
              : list.length
                ? 'connected'
                : 'disconnected',
        )
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [activeCompany])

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
      .catch(() => {
        if (!cancelled) setWaStatus('error')
      })
    return () => {
      cancelled = true
    }
  }, [activeCompany])

  useEffect(() => {
    if (!activeCompany || !KSEF_ENABLED) {
      setLoading(false)
      return
    }

    // Fetch KSeF integration status
    async function fetchKsefStatus() {
      try {
        const response = await fetch(`/api/integrations/ksef?company_id=${activeCompany!.id}`)
        const data = await response.json()

        if (data.integration) {
          // Check connection_status field, not just existence
          if (data.integration.connection_status === 'connected') {
            setKsefStatus('connected')
          } else if (
            ['error', 'auth_error', 'sync_error', 'no_permission'].includes(data.integration.connection_status)
          ) {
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
      description:
        'Automatyczna komunikacja z klientami przez WhatsApp. Odbieraj dokumenty, odpowiadaj na pytania i wysyłaj powiadomienia.' +
        (waStatus === 'connected' && waInfo?.displayNumber ? ` Numer MiSKi: ${waInfo.displayNumber}.` : '') +
        (waInfo?.lastMessageAt
          ? ` Ostatnia wiadomość: ${new Date(waInfo.lastMessageAt).toLocaleString(APP_LOCALE, { dateStyle: 'short', timeStyle: 'short' })}.`
          : '') +
        (waStatus === 'error' ? ' Meta nie potwierdziła połączenia - sprawdź konfigurację.' : ''),
      icon: <MessageSquare className="h-8 w-8 text-green-700 dark:text-green-400" />,
      status: waStatus,
      configUrl: '/settings/whatsapp',
      docsUrl: '/settings/whatsapp',
    },
    ...(CLIENT_COMM_ENABLED
      ? [
          {
            id: 'client-comm',
            name: CC_T.integration.name,
            description: CC_T.integration.desc,
            icon: <MessageSquare className="h-8 w-8 text-emerald-700" />,
            status: clientCommStatus,
            configUrl: '/settings/komunikacja-klientow',
            actionLabel: CC_T.integration.open,
          },
        ]
      : []),
    {
      id: 'google-calendar',
      name: GT.name,
      description: GT.integrationDesc,
      icon: <CalendarDays className="h-8 w-8 text-blue-600" />,
      status: gcalStatus,
      configUrl: '/integrations/kalendarz-google',
      actionLabel: GT.open,
    },
    {
      id: 'ksef',
      name: 'KSeF',
      description:
        'Integracja z Krajowym Systemem e-Faktur. Umożliwia pobieranie faktur kosztowych i wysyłanie faktur sprzedażowych.',
      icon: <FileText className="h-8 w-8 text-blue-600" />,
      status: ksefStatus,
      configUrl: '/integrations/ksef',
    },
    {
      id: 'bank',
      name: 'Rachunki bankowe',
      description:
        'Rachunki firmy: dodaj rachunek ręcznie albo przywróć usunięty. Rachunek z wgranego wyciągu dodaje się sam. Historię rachunków widać w Rachunkach firmy (kliknij kafelek rachunku). Połączenia z bankiem w tej wersji nie ma – wyciągi wgrywa się z plików.',
      icon: <Landmark className="h-8 w-8 text-sky-700" />,
      status: 'file_import',
      configUrl: '/integrations/bank',
      actionLabel: 'Otwórz',
    },
    {
      id: 'shop',
      name: 'Продаж через інтернет (Prom.ua, Rozetka)',
      description:
        'Для інтернет-магазинів: замовлення з Prom.ua і Rozetka завантажуються самі, рахунки до них – одним кліком, оплати LiqPay, WayForPay і PayPal привʼязуються до рахунків, зведені виплати – до виписки, собівартість продажу зі складу методом FIFO і щомісячний звіт для бухгалтера.',
      icon: <ShoppingBag className="h-8 w-8 text-orange-700 dark:text-orange-400" />,
      status: shopStatus,
      configUrl: '/integrations/sprzedaz-online',
      actionLabel: 'Відкрити',
    },
  ]
  if (!KSEF_ENABLED) integrations = integrations.filter(i => i.id !== 'ksef')

  if (!activeCompany) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[400px] text-center">
        <Settings className="h-12 w-12 text-muted-foreground mb-4" />
        <h2 className="text-xl font-semibold mb-2">Wybierz firmę</h2>
        <p className="text-muted-foreground">Aby zarządzać integracjami, najpierw wybierz firmę z listy.</p>
      </div>
    )
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Integracje</h1>
      </div>

      {/* Integrations Grid */}
      <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
        {integrations.map(integration => {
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
                <CardDescription className="text-sm leading-relaxed">{integration.description}</CardDescription>
              </CardContent>
              <CardFooter className="flex gap-2 pt-4 border-t">
                <Button asChild className="flex-1">
                  <Link href={integration.configUrl}>
                    <Settings className="h-4 w-4 mr-2" />
                    {integration.actionLabel ?? 'Konfiguruj'}
                  </Link>
                </Button>
                {integration.docsUrl && (
                  <Button aria-label="Dokumentacja (otwiera się w nowym oknie)" variant="outline" size="icon" asChild>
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
            Pracujemy nad nowymi integracjami. Jeśli potrzebujesz połączenia z innym systemem, powiedz nam o tym -
            chętnie poznamy Twoje potrzeby i będziemy pracować nad wdrożeniem.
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

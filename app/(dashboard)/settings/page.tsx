'use client'

import { useRouter } from 'next/navigation'
import { useApp } from '@/lib/context'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Building2, Plug, ChevronRight } from 'lucide-react'
import Link from 'next/link'

export default function SettingsPage() {
  const { viewMode, activeCompany } = useApp()
  
  const isAccountant = viewMode === 'accountant'
  const isClient = viewMode === 'client'
  
  const settingsCards = [
    {
      id: 'company-data',
      title: 'Aktualizacja danych firmy',
      description: isClient 
        ? 'Edytuj dane swojej firmy i pobierz je automatycznie z rejestru GUS'
        : 'Zarządzaj danymi firm w systemie',
      icon: Building2,
      href: '/companies',
      badge: activeCompany?.name,
    },
    {
      id: 'integrations',
      title: 'Integracje',
      description: 'Połącz KSeF, bankowość, e-maile i inne usługi',
      icon: Plug,
      href: '/integrations',
      badge: 'Nowe',
    },
  ]
  
  return (
    <div className="flex-1 space-y-6 p-6">
      <div>
        <h1 className="text-3xl font-bold tracking-tight">Ustawienia</h1>
        <p className="text-muted-foreground mt-2">
          {isClient 
            ? 'Zarządzaj swoim kontem i integracjami'
            : 'Zarządzaj ustawieniami systemu'}
        </p>
      </div>

      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
        {settingsCards.map((card) => {
          const Icon = card.icon
          return (
            <Link key={card.id} href={card.href}>
              <Card className="cursor-pointer transition-all hover:shadow-md hover:border-primary/50 h-full">
                <CardHeader>
                  <div className="flex items-start justify-between">
                    <div className="flex items-start gap-3 flex-1">
                      <div className="p-2 bg-primary/10 rounded-lg">
                        <Icon className="h-5 w-5 text-primary" />
                      </div>
                      <div className="flex-1 min-w-0">
                        <CardTitle className="text-lg">{card.title}</CardTitle>
                        <CardDescription className="text-sm mt-1">
                          {card.description}
                        </CardDescription>
                      </div>
                    </div>
                    <ChevronRight className="h-5 w-5 text-muted-foreground ml-2 flex-shrink-0" />
                  </div>
                </CardHeader>
                {card.badge && (
                  <CardContent>
                    <div className="inline-block px-2 py-1 text-xs font-semibold rounded-full bg-primary/10 text-primary">
                      {card.badge}
                    </div>
                  </CardContent>
                )}
              </Card>
            </Link>
          )
        })}
      </div>
    </div>
  )
}

'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { useApp } from '@/lib/context'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Building2, Plug, ChevronRight, SlidersHorizontal, ReceiptText, KeyRound, BellRing, Mail, BarChart3, Users, MessageSquareText, Stamp, History } from 'lucide-react'
import { ST } from '@/lib/stamps/texts'
import { AL_T } from '@/lib/activity-log/texts'
import { CC_T } from '@/lib/client-comm/texts'
import { useCompanyAccess } from '@/lib/use-company-access'
import { isTeamAdminRole } from '@/lib/team'
import Link from 'next/link'
import { EmailAddressText } from '@/components/ui/email-address-text'
import { displayCompanyName } from '@/lib/company/display-name'

export default function SettingsPage() {
  const { viewMode, activeCompany } = useApp()
  
  const isAccountant = viewMode === 'accountant'
  const isClient = viewMode === 'client'
  const access = useCompanyAccess(activeCompany?.id)
  // Ustawienia programu widzi tylko administrator firmy (serwer i tak sprawdza rolę przy zapisie)
  const isCompanyAdmin = !!access && (access.isSuperAdmin || isTeamAdminRole(access.role))
  // Ustawienia faktur: dla osób z dostępem do faktur w wybranej firmie (wcześniej w menu bocznym)
  const canInvoices = isClient && !!activeCompany && !!access?.view.invoices
  // Adres e-mail firmy do dokumentów: dla osób z dostępem do dokumentów w wybranej firmie
  const canDocuments = isClient && !!activeCompany && !!access?.view.documents
  // Rzeczywisty adres wybranej firmy (np. fachowcy@dokumenty.mojasuperksiegowa.pl) w opisie kafelka
  const [inboxAddress, setInboxAddress] = useState<string | null>(null)
  useEffect(() => {
    setInboxAddress(null)
    if (!canDocuments || !activeCompany) return
    let off = false
    fetch(`/api/documents/email-inbox?companyId=${encodeURIComponent(activeCompany.id)}`)
      .then(r => (r.ok ? r.json() : null))
      .then(j => !off && setInboxAddress(j?.address ?? null))
      .catch(() => undefined)
    return () => {
      off = true
    }
  }, [canDocuments, activeCompany?.id])
  
  const settingsCards: { id: string; title: string; description: React.ReactNode; icon: typeof Building2; href: string; badge?: string }[] = [
    {
      id: 'password',
      title: 'Zmiana hasła',
      description: 'Ustaw własne hasło do logowania, np. w miejsce tymczasowego',
      icon: KeyRound,
      href: '/settings/password',
    },
    {
      id: 'notifications',
      title: 'Powiadomienia',
      description: 'Wiadomości: dymek na ekranie i licznik na ikonie aplikacji, jak w WhatsApp. Tu możesz je wyłączyć.',
      icon: BellRing,
      href: '/settings/notifications',
    },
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
    // Dostępy firmy (zespół i uprawnienia): ten sam ekran co Firma → Dostępy firmy w menu bocznym,
    // bo uprawnień ludzie często szukają w Ustawieniach (a w Trybie księgowej grupy Firma nie ma)
    ...(activeCompany && (access?.view.team || access?.isSuperAdmin)
      ? [
          {
            id: 'team',
            title: 'Dostępy firmy',
            description: 'Kto ma dostęp do firmy: zapraszanie osób, role i uprawnienia, odebranie dostępu',
            icon: Users,
            href: '/client/my-accountants',
            badge: activeCompany?.name,
          },
        ]
      : []),
    ...(canDocuments
      ? [
          {
            id: 'email',
            title: 'Adres e-mail firmy',
            description: inboxAddress ? (
              <>
                Twój adres do dokumentów:
                <br />
                <EmailAddressText address={inboxAddress} className="font-medium text-foreground" />
                <br />
                Jak go używać i jak go zmienić. Stopki maili pracowników.
              </>
            ) : (
              'Adres firmy do dokumentów: jak go używać i jak go zmienić. Stopki maili pracowników.'
            ),
            icon: Mail,
            href: '/settings/email',
            badge: activeCompany?.name,
          },
        ]
      : []),
    ...(canInvoices
      ? [
          {
            id: 'invoices',
            title: 'Ustawienia faktur',
            description: 'Numeracja i domyślne, konta bankowe, katalog, e-mail i przypomnienia, kategorie kosztów, przeniesienie z innego programu',
            icon: ReceiptText,
            href: '/settings/invoices',
            badge: activeCompany?.name,
          },
        ]
      : []),
    // Komunikacja firmy z JEJ klientami (numer firmy, szablony powiadomień) – osobno od rozmów z MiSKĄ i księgową
    ...(isClient && activeCompany
      ? [
          {
            id: 'client-comm',
            title: CC_T.title,
            description: CC_T.settingsCardDesc,
            icon: MessageSquareText,
            href: '/settings/komunikacja-klientow',
            badge: activeCompany?.name,
          },
        ]
      : []),
    // Pieczątki i podpisy odwzorowane (skany) do wstawiania na PDF; zarządza Właściciel/Administrator, używa ten, komu udostępnią
    ...(isClient && activeCompany
      ? [
          {
            id: 'stamps',
            title: ST.title,
            description: ST.settingsCard,
            icon: Stamp,
            href: '/settings/pieczatki',
            badge: activeCompany?.name,
          },
        ]
      : []),
    {
      id: 'integrations',
      title: 'Integracje',
      description: 'Połącz KSeF, bankowość, e-maile i inne usługi',
      icon: Plug,
      href: '/integrations',
      badge: 'Nowe',
    },
    ...(isCompanyAdmin
      ? [
          {
            id: 'program',
            title: 'Ustawienia programu',
            description: 'Ustawienia tej firmy: włączanie i wyłączanie modułów, kategorie kosztów i zakresy. Tylko dla administratora.',
            icon: SlidersHorizontal,
            href: '/settings/program',
            badge: activeCompany?.name,
          },
          {
            id: 'activity-history',
            title: AL_T.historyTitle,
            description: AL_T.settingsCard,
            icon: History,
            href: '/settings/historia',
            badge: activeCompany?.name,
          },
          {
            id: 'usage',
            title: 'Zużycie',
            description: 'Ile firma wykorzystała w miesiącu: faktury, pobrania z KSeF, odczyty AI, WhatsApp i miejsce na dokumenty',
            icon: BarChart3,
            href: '/settings/zuzycie',
            badge: activeCompany?.name,
          },
        ]
      : []),
  ]
  
  return (
    <div className="flex-1 space-y-6 p-6">
      <div>
        <h1 className="text-3xl font-bold tracking-tight">Ustawienia</h1>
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
                    <div className="inline-block max-w-full truncate px-2 py-1 text-xs font-semibold rounded-full bg-primary/10 text-primary" title={card.badge}>
                      {displayCompanyName(card.badge)}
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

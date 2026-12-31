'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { useApp } from '@/lib/context'
import {
  Building2,
  Plug,
  ChevronRight,
  SlidersHorizontal,
  ReceiptText,
  KeyRound,
  BellRing,
  Mail,
  BarChart3,
  Users,
  MessageSquareText,
  Stamp,
  History,
  Sparkles,
  Bomb,
  Download,
} from 'lucide-react'
import { ST } from '@/lib/stamps/texts'
import { AL_T } from '@/lib/activity-log/texts'
import { CC_T } from '@/lib/client-comm/texts'
import { CLIENT_COMM_ENABLED } from '@/lib/client-comm/enabled'
import { useCompanyAccess } from '@/lib/use-company-access'
import { isTeamAdminRole } from '@/lib/team'
import Link from 'next/link'
import { EmailAddressText } from '@/components/ui/email-address-text'
import { displayCompanyName } from '@/lib/company/display-name'
import { LayoutSwitchCard } from '@/components/nav/layout-switch'
import { useNavModel } from '@/components/nav/use-nav-model'
import {
  MANAGEMENT_CARDS,
  SETTINGS_SECTIONS,
  SETTINGS_V2,
  type SettingsSection,
} from '@/components/nav/settings-version'

export default function SettingsPage() {
  const { viewMode, activeCompany } = useApp()

  const isAccountant = viewMode === 'accountant'
  const isClient = viewMode === 'client'
  const access = useCompanyAccess(activeCompany?.id)
  const nav = useNavModel()
  // Ustawienia programu widzi tylko administrator firmy (serwer i tak sprawdza rolę przy zapisie)
  const isCompanyAdmin = !!access && (access.isSuperAdmin || isTeamAdminRole(access.role))
  // Ustawienia faktur: dla osób z dostępem do faktur w wybranej firmie (wcześniej w menu bocznym)
  const canInvoices = isClient && !!activeCompany && !!access?.view.invoices
  // Adres e-mail firmy do dokumentów: dla osób z dostępem do dokumentów w wybranej firmie
  const canDocuments = isClient && !!activeCompany && !!access?.view.documents
  // Rzeczywisty adres wybranej firmy (np. kupcy@pl.misk.work) w opisie kafelka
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

  type SettingsCard = {
    id: string
    title: string
    description: React.ReactNode
    icon: typeof Building2
    href: string
    section?: SettingsSection
  }
  const settingsCards: SettingsCard[] = [
    {
      id: 'password',
      section: 'konto' as const,
      title: 'Zmiana hasła',
      description: 'Własne hasło do logowania',
      icon: KeyRound,
      href: '/settings/password',
    },
    {
      id: 'notifications',
      section: 'konto' as const,
      title: 'Powiadomienia',
      description: 'Dymek na ekranie i licznik na ikonie aplikacji',
      icon: BellRing,
      href: '/settings/notifications',
    },
    {
      id: 'my-data',
      section: 'konto' as const,
      title: 'Pobierz swoje dane',
      description: 'Plik z danymi Twojego konta, bez danych firm',
      icon: Download,
      href: '/api/user/moje-dane',
    },
    {
      id: 'company-data',
      section: 'firma' as const,
      title: SETTINGS_V2 ? 'Dane firmy' : 'Aktualizacja danych firmy',
      description: isClient ? 'Nazwa, adres i NIP, pobieranie z GUS' : 'Dane firm, które prowadzisz',
      icon: Building2,
      href: '/companies',
    },
    // Dostępy firmy (zespół i uprawnienia): ten sam ekran co Firma → Dostępy firmy w menu bocznym,
    // bo uprawnień ludzie często szukają w Ustawieniach (a w Trybie księgowej grupy Firma nie ma).
    // nav.isAdmin: osoby, które wcześniej miały tu osobny kafelek „Użytkownicy i uprawnienia” (ten sam ekran)
    ...(activeCompany && (access?.view.team || access?.isSuperAdmin || nav.isAdmin)
      ? [
          {
            id: 'team',
            section: 'firma' as const,
            title: 'Dostępy firmy',
            description: 'Osoby, role, uprawnienia i zaproszenia',
            icon: Users,
            href: '/client/my-accountants',
          },
        ]
      : []),
    ...(canDocuments
      ? [
          {
            id: 'email',
            section: 'firma' as const,
            title: 'Adres e-mail firmy',
            description: inboxAddress ? (
              <>
                <EmailAddressText address={inboxAddress} className="font-medium text-foreground" />{' '}
                <span>i stopki maili</span>
              </>
            ) : (
              'Adres do dokumentów i stopki maili'
            ),
            icon: Mail,
            href: '/settings/email',
          },
        ]
      : []),
    ...(canInvoices
      ? [
          {
            id: 'invoices',
            section: 'firma' as const,
            title: 'Ustawienia faktur',
            description: 'Numeracja, konta, przypomnienia, koszty',
            icon: ReceiptText,
            href: '/settings/invoices',
          },
        ]
      : []),
    // Komunikacja firmy z JEJ klientami (numer firmy, szablony powiadomień) – osobno od rozmów z MiSKą i księgową
    ...(CLIENT_COMM_ENABLED && isClient && activeCompany
      ? [
          {
            id: 'client-comm',
            section: 'polaczenia' as const,
            title: CC_T.title,
            description: CC_T.settingsCardDesc,
            icon: MessageSquareText,
            href: '/settings/komunikacja-klientow',
          },
        ]
      : []),
    // Pieczątki i podpisy odwzorowane (skany) do wstawiania na PDF; zarządza Właściciel/Administrator, używa ten, komu udostępnią
    ...(isClient && activeCompany
      ? [
          {
            id: 'stamps',
            section: 'firma' as const,
            title: ST.title,
            description: ST.settingsCard,
            icon: Stamp,
            href: '/settings/pieczatki',
          },
        ]
      : []),
    // Panel Bomba: przeniesienie danych klienta ze starego biura i starych programów (skrytka, rozpoznawanie, checklista)
    ...(activeCompany && (isAccountant || isCompanyAdmin)
      ? [
          {
            id: 'panel-bomba',
            section: 'program' as const,
            title: 'Panel Bomba',
            description: 'Przenoszenie danych ze starego biura',
            icon: Bomb,
            href: '/przeniesienie',
          },
        ]
      : []),
    {
      id: 'integrations',
      section: 'polaczenia' as const,
      title: SETTINGS_V2 ? 'Integracje: KSeF, bank, e-mail' : 'Integracje',
      description: 'Połączenia z innymi usługami',
      icon: Plug,
      href: '/integrations',
    },
    // Każda osoba: „Mój program” (własny kolor i menu, prośby o moduły); część „Cała firma” widzi administrator
    {
      id: 'program',
      section: 'program' as const,
      title: 'Ustawienia programu',
      description: isCompanyAdmin ? 'Twój kolor i menu, moduły firmy' : 'Twój kolor i menu, prośby o moduły',
      icon: SlidersHorizontal,
      href: '/settings/program',
    },
    ...(isCompanyAdmin
      ? [
          {
            id: 'activity-history',
            section: 'historia' as const,
            title: AL_T.historyTitle,
            description: AL_T.settingsCard,
            icon: History,
            href: '/settings/historia',
          },
          {
            id: 'usage',
            section: 'program' as const,
            title: 'Zużycie',
            description: 'Faktury, KSeF, AI i WhatsApp w tym miesiącu',
            icon: BarChart3,
            href: '/settings/zuzycie',
          },
        ]
      : []),
  ]

  // Etap 4: pozycje dawnego „Zarządzania” jako karty – widoczność liczy menu (te same warunki co w skrótach)
  const cards: SettingsCard[] = SETTINGS_V2
    ? [
        ...settingsCards,
        ...nav.managementNavItems
          .filter(i => MANAGEMENT_CARDS[i.href] && !settingsCards.some(c => c.href === i.href))
          .map(i => ({ id: i.href, icon: i.icon, href: i.href, ...MANAGEMENT_CARDS[i.href] })),
      ]
    : settingsCards
  const groups = SETTINGS_V2
    ? SETTINGS_SECTIONS.map(sec => ({ ...sec, cards: cards.filter(c => c.section === sec.id) })).filter(
        g => g.cards.length > 0,
      )
    : [{ id: 'all', title: '', cards }]

  return (
    <div className="flex-1 space-y-6 p-6">
      <div>
        <h1 className="text-3xl font-bold tracking-tight">Ustawienia</h1>
        {activeCompany && (
          <p className="mt-1 text-sm text-muted-foreground">
            <span>Wybrana firma</span>:{' '}
            <span className="font-medium text-foreground">{displayCompanyName(activeCompany.name)}</span>
          </p>
        )}
      </div>

      <LayoutSwitchCard />

      {groups.map(group => (
        <section key={group.id} className="space-y-3">
          {group.title && (
            <h2 className="text-xs font-semibold uppercase tracking-[0.14em] text-muted-foreground">{group.title}</h2>
          )}
          {/* Liczba kolumn wg miejsca na ekranie (nie wg okna: obok bywa menu i kalendarz), wszystkie kafelki równe */}
          <div className="grid gap-3 sm:auto-rows-fr sm:grid-cols-[repeat(auto-fill,minmax(18rem,1fr))]">
            {group.cards.map(card => {
              const Icon = card.icon
              // Plik z API: zwykły link pobierania (Link z Next pobierałby go z wyprzedzeniem)
              const Wrap = card.href.startsWith('/api/') ? 'a' : Link
              return (
                <Wrap
                  key={card.id}
                  href={card.href}
                  {...(Wrap === 'a' ? { download: true } : {})}
                  className="flex items-start gap-3 rounded-2xl border border-border/80 bg-card p-4 text-card-foreground shadow-soft transition-all hover:border-primary/50 hover:shadow-md"
                >
                  <span className="shrink-0 rounded-lg bg-primary/10 p-2">
                    <Icon className="h-5 w-5 text-primary" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block font-semibold leading-snug tracking-tight">{card.title}</span>
                    <span className="mt-1 block text-sm text-muted-foreground">{card.description}</span>
                  </span>
                  <ChevronRight className="mt-0.5 h-5 w-5 shrink-0 text-muted-foreground" />
                </Wrap>
              )
            })}
          </div>
        </section>
      ))}
    </div>
  )
}

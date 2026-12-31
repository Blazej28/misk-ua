'use client'

import { useRef } from 'react'
import { UiScaleControl } from '@/components/ui-scale-control'
import { CompanyInboxMenuLabel, usePrefetchMenuInboxAddress } from '@/components/nav/company-inbox-menu-label'
import { LogOut, Settings, ReceiptText, Sun, Moon, Palette, Monitor, Languages, Check, Star, Undo2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { cn } from '@/lib/utils'
import { useTheme } from '@/lib/theme-provider'
import { useLanguage } from '@/components/language-provider'
import { UI_LANGUAGES } from '@/lib/i18n/core'
import { HeaderShortcuts, OPEN_SHORTCUTS_EVENT } from '@/components/nav/header-shortcuts'
import { NewMenuButton } from '@/components/nav/new-menu-button'
import { SidebarTrigger } from '@/components/ui/sidebar'
import { HeaderBackButton } from '@/components/pwa/back-button'
import { Separator } from '@/components/ui/separator'
import { CompanySwitcher } from '@/components/company-switcher'
import { isPersonalPath } from '@/components/personal/account-type-switcher'
import { usePathname } from 'next/navigation'
import { useApp } from '@/lib/context'
import { useAuth } from '@/lib/auth'
import { NotificationsBell } from '@/components/notifications-bell'
import { CalendarPanelToggle } from '@/components/cal-panel/calendar-toggle'
import { PreviousCompanyButton, PreviousCompanyTracker } from '@/components/nav/previous-company'
import { LayoutSwitchMenuItem } from '@/components/nav/layout-switch'
import { UndoButton, openUndo } from '@/components/activity/undo-button'
import { AL_T } from '@/lib/activity-log/texts'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { AutoTimePill } from '@/components/office/auto-time-pill'
import { MessagesIndicator } from '@/components/messages-indicator'
import Link from 'next/link'
import { useCompanyAccess } from '@/lib/use-company-access'
import { TourButton, TourMenuItem } from '@/components/tour/tour-center'

// App Header component for the dashboard
export function AppHeader() {
  const { currentUser, viewMode, activeCompany } = useApp()
  const undoPicked = useRef(false)
  const access = useCompanyAccess(viewMode === 'client' ? activeCompany?.id : null)
  const canInvoiceSettings = viewMode === 'client' && !!access?.view.invoices
  const { logout } = useAuth()
  const personal = isPersonalPath(usePathname())
  // У приватній частині шестерня і «Налаштування» в меню облікового запису відкривають особисті налаштування, а не налаштування фірми
  // Adres e-mail firmy do menu konta pobieramy od razu, żeby po otwarciu menu był gotowy (bez podmiany i skoku)
  usePrefetchMenuInboxAddress(personal ? null : (activeCompany?.id ?? null), currentUser.email, personal)
  const settingsHref = personal ? '/prywatne?tab=ustawienia' : '/settings'
  const { theme, setTheme } = useTheme()
  const { lang, setLang } = useLanguage()
  const initials = (currentUser?.name ?? '')
    .split(' ')
    .filter(Boolean)
    .map(n => n[0])
    .join('')
    .slice(0, 2)
    .toUpperCase()

  return (
    <header className="sticky top-0 z-40 min-w-0 border-b border-border/70 bg-background/75 backdrop-blur-xl backdrop-saturate-150 supports-[backdrop-filter]:bg-background/65">
      <div className="flex h-14 min-w-0 items-center gap-1 px-2.5 md:h-16 md:gap-2 md:px-4 lg:px-8">
        {/* Na telefonie menu jest w dolnym pasku („Więcej”); konto prywatne ma własne menu boczne */}
        {/* Zwiń / pokaż menu boczne: wyraźny, w kolorze marki (zgłoszenie klientki – szara ikona była niewidoczna) */}
        <SidebarTrigger
          title="Zwiń / pokaż menu (Ctrl+B)"
          aria-label="Zwiń lub pokaż menu boczne"
          className={cn(
            '-ml-1 h-9 w-9 shrink-0 rounded-lg bg-[oklch(0.62_0.14_166)] text-white shadow-[0_4px_12px_-4px_oklch(0.55_0.13_166/0.7)] ring-1 ring-[oklch(0.55_0.13_166)] hover:bg-[oklch(0.56_0.14_166)] hover:text-white [&_svg]:!size-5',
            !personal && 'max-md:hidden',
          )}
        />
        {/* W zainstalowanej aplikacji nie ma paska przeglądarki, więc własne „Wstecz” */}
        <HeaderBackButton />

        <Separator orientation="vertical" className="mx-1 h-6 bg-border/80 max-md:hidden" />

        {/* Jedna lista: firmy + konto prywatne (imię i nazwisko – własny PIT); od 14.12.2026 bez osobnego „Firma / Prywatne” */}
        <CompanySwitcher />
        <PreviousCompanyTracker />
        {!personal && <PreviousCompanyButton className="shrink-0 max-md:hidden" />}

        {/* 4 skróty do ulubionych kart („+ Dodaj skrót do karty”); na telefonie pasek pod nagłówkiem */}
        {!personal && <HeaderShortcuts variant="bar" className="ml-1 min-w-0 shrink overflow-hidden max-md:hidden" />}

        <div className="flex-1 max-md:hidden" />

        {/* Pola „Szukaj… Ctrl K” w górnym pasku nie ma (od 14.12.2026); okno wyszukiwarki otwiera sam skrót Ctrl+K (components/search) */}

        {/* „+ Nowy”: szybkie dodawanie na komputerze (na telefonie to „+” w dolnym pasku) */}
        {!personal && viewMode === 'client' && <NewMenuButton className="max-md:hidden" />}

        {/* Czas pracy księgowej przy kliencie (liczy się sam, tylko w firmach klientów) */}
        {!personal && viewMode === 'accountant' && <AutoTimePill />}

        {/* Język, motyw i Ustawienia są w menu pod avatarem (14.12: u góry zostają Kalendarz, Wiadomości, dzwonek) */}

        {/* Wiadomości: czerwona kropka z liczbą nowych */}
        {!personal && (
          <div className="max-lg:hidden">
            <MessagesIndicator />
          </div>
        )}

        {/* Samouczki krok po kroku (czapka): samouczki modułów firmy, a na koncie prywatnym – konta prywatnego */}
        <TourButton className={cn(!personal && viewMode === 'accountant' && 'max-sm:hidden')} />

        {/* Kalendarz (przycisk – panel nie pokazuje się sam) i powiadomienia */}
        {!personal && <CalendarPanelToggle />}
        {!personal && <NotificationsBell />}

        {/* User Menu; „Cofnij” (10 ostatnich własnych zmian, Ctrl+Z) jest pierwszą pozycją tego menu i otwiera się pod avatarem */}
        <UndoButton>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="ghost"
                className="ml-0.5 h-10 gap-2 rounded-xl px-1 md:ml-1 md:pl-1 md:pr-2.5"
                title={currentUser.name}
                data-tour="account-menu"
              >
                <span className="flex h-8 w-8 items-center justify-center rounded-full bg-[linear-gradient(140deg,oklch(0.74_0.14_166),oklch(0.45_0.12_240))] text-[12px] font-semibold text-white shadow-[0_4px_12px_-4px_oklch(0.55_0.13_200/0.6)] ring-2 ring-background">
                  {initials}
                </span>
                <span className="hidden max-w-[140px] truncate text-sm font-medium xl:inline">
                  {currentUser.name.split(' ')[0]}
                </span>
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent
              align="end"
              className="w-72"
              onCloseAutoFocus={e => {
                // Lista „Cofnij ruch” otwiera się dopiero po zamknięciu menu i bez powrotu fokusu na avatar (zamykał ją od razu)
                if (!undoPicked.current) return
                undoPicked.current = false
                e.preventDefault()
                openUndo()
              }}
            >
              <DropdownMenuLabel>
                <div className="flex flex-col">
                  <span title={currentUser.email}>{currentUser.name}</span>
                  {/* Adres do przekazywania dokumentów + „Kopiuj”: firma → adres bieżącej firmy, Prywatne → prywatny adres konta */}
                  <CompanyInboxMenuLabel
                    companyId={personal ? null : (activeCompany?.id ?? null)}
                    personal={personal}
                    userEmail={currentUser.email}
                  />
                </div>
              </DropdownMenuLabel>
              <DropdownMenuSeparator />
              {/* „Cofnij ruch” pod imieniem i nazwiskiem (od 14.12.2026 zamiast przycisku w górnym pasku) */}
              {!personal && activeCompany && (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <DropdownMenuItem
                      onClick={() => {
                        undoPicked.current = true
                      }}
                      className="cursor-pointer items-start"
                    >
                      <Undo2 className="mt-0.5 h-4 w-4 mr-2 text-current" />
                      <span className="min-w-0 flex-1">
                        <span className="flex items-baseline justify-between gap-2">
                          {AL_T.undo}
                          <span className="text-xs opacity-75">Ctrl+Z</span>
                        </span>
                        <span className="block text-xs opacity-75">{AL_T.undoSubtitle}</span>
                      </span>
                    </DropdownMenuItem>
                  </TooltipTrigger>
                  {/* Chmurka: cofa zmianę danych, nie stronę (na telefonie to samo mówi dopisek i nagłówek listy) */}
                  <TooltipContent side="left" sideOffset={6} className="max-w-64 text-pretty">
                    {AL_T.undoCloud}
                  </TooltipContent>
                </Tooltip>
              )}
              {/* Ustawienia tylko w menu konta (14.12) */}
              <DropdownMenuItem asChild className="cursor-pointer">
                <Link href={settingsHref}>
                  <Settings className="h-4 w-4 mr-2" />
                  Ustawienia
                </Link>
              </DropdownMenuItem>
              {!personal && viewMode === 'accountant' && <TourMenuItem />}
              {!personal && <LayoutSwitchMenuItem />}
              {/* A- / A+: zmniejsza albo powiększa cały program (zapamiętane w tej przeglądarce) */}
              <UiScaleControl />
              {!personal && (
                <DropdownMenuItem
                  onClick={() => window.dispatchEvent(new Event(OPEN_SHORTCUTS_EVENT))}
                  className="cursor-pointer"
                >
                  <Star className="h-4 w-4 mr-2" />
                  Skróty do kart
                </DropdownMenuItem>
              )}
              {/* Język i motyw tylko tutaj (górny pasek: Kalendarz, Wiadomości, dzwonek) */}
              <DropdownMenuSub>
                <DropdownMenuSubTrigger>
                  <Languages className="h-4 w-4 mr-2" />
                  Język:{' '}
                  <span className="ml-1 font-semibold" data-no-i18n>
                    {UI_LANGUAGES.find(l => l.code === lang)?.short}
                  </span>
                </DropdownMenuSubTrigger>
                <DropdownMenuSubContent>
                  {UI_LANGUAGES.map(l => (
                    <DropdownMenuItem key={l.code} onClick={() => setLang(l.code)} className="cursor-pointer">
                      <span className="flex-1" data-no-i18n>
                        {l.label}
                      </span>
                      {l.code === lang && <Check className="h-4 w-4" />}
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuSubContent>
              </DropdownMenuSub>
              <DropdownMenuSub>
                <DropdownMenuSubTrigger>
                  {theme === 'dark' ? <Moon className="h-4 w-4 mr-2" /> : <Sun className="h-4 w-4 mr-2" />}
                  Motyw
                </DropdownMenuSubTrigger>
                <DropdownMenuSubContent>
                  <DropdownMenuItem onClick={() => setTheme('light')} className="cursor-pointer">
                    <Sun className="h-4 w-4 mr-2" />
                    Jasny{theme === 'light' && <Check className="ml-auto h-4 w-4" />}
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={() => setTheme('dark')} className="cursor-pointer">
                    <Moon className="h-4 w-4 mr-2" />
                    Ciemny{theme === 'dark' && <Check className="ml-auto h-4 w-4" />}
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={() => setTheme('system')} className="cursor-pointer">
                    <Monitor className="h-4 w-4 mr-2" />
                    Systemowy{theme === 'system' && <Check className="ml-auto h-4 w-4" />}
                  </DropdownMenuItem>
                </DropdownMenuSubContent>
              </DropdownMenuSub>
              {!personal && activeCompany && (
                <DropdownMenuItem asChild className="cursor-pointer">
                  <Link href="/settings/program#moj-kolor">
                    <Palette className="h-4 w-4 mr-2" />
                    Mój kolor
                  </Link>
                </DropdownMenuItem>
              )}
              {canInvoiceSettings && !personal && (
                <DropdownMenuItem asChild className="cursor-pointer">
                  <Link href="/settings/invoices">
                    <ReceiptText className="h-4 w-4 mr-2" />
                    Ustawienia faktur
                  </Link>
                </DropdownMenuItem>
              )}
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={logout} className="cursor-pointer text-red-600 focus:text-red-600">
                <LogOut className="h-4 w-4 mr-2" />
                Wyloguj się
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </UndoButton>
      </div>
      {!personal && <HeaderShortcuts variant="strip" className="px-2.5 pb-2 md:hidden" />}
    </header>
  )
}

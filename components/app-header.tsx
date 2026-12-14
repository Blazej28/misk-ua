'use client'

import { UiScaleControl } from '@/components/ui-scale-control'
import { CompanyInboxMenuLabel, usePrefetchMenuInboxAddress } from '@/components/nav/company-inbox-menu-label'
import { Search, LogOut, Settings, ReceiptText, Sun, Moon, Monitor, Languages, Check, Star } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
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
import { OPEN_MORE_EVENT } from '@/components/nav/mobile-bottom-nav'
import { HeaderShortcuts, OPEN_SHORTCUTS_EVENT } from '@/components/nav/header-shortcuts'
import { SidebarTrigger } from '@/components/ui/sidebar'
import { HeaderBackButton } from '@/components/pwa/back-button'
import { Separator } from '@/components/ui/separator'
import { CompanySwitcher } from '@/components/company-switcher'
import { AccountTypeSwitcher, isPersonalPath } from '@/components/personal/account-type-switcher'
import { usePathname } from 'next/navigation'
import { ThemeToggle } from '@/components/theme-toggle'
import { LanguageSwitcher } from '@/components/language-switcher'
import { useApp } from '@/lib/context'
import { useAuth } from '@/lib/auth'
import { NotificationsBell } from '@/components/notifications-bell'
import { CalendarPanelToggle } from '@/components/cal-panel/calendar-toggle'
import { UndoButton } from '@/components/activity/undo-button'
import { AutoTimePill } from '@/components/office/auto-time-pill'
import { MessagesIndicator } from '@/components/messages-indicator'
import Link from 'next/link'
import { useCompanyAccess } from '@/lib/use-company-access'
import { focusPageSearch, setPageSearchQuery, usePageSearchState } from '@/lib/page-search'
import { useEffect, useRef } from 'react'

// App Header component for the dashboard
export function AppHeader() {
  const { currentUser, viewMode, activeCompany } = useApp()
  const access = useCompanyAccess(viewMode === 'client' ? activeCompany?.id : null)
  const canInvoiceSettings = viewMode === 'client' && !!access?.view.invoices
  const { logout } = useAuth()
  const personal = isPersonalPath(usePathname())
  // У приватній частині шестерня і «Налаштування» в меню облікового запису відкривають особисті налаштування, а не налаштування фірми
  // Adres e-mail firmy do menu konta pobieramy od razu, żeby po otwarciu menu był gotowy (bez podmiany i skoku)
  usePrefetchMenuInboxAddress(personal ? null : activeCompany?.id ?? null, currentUser.email)
  const settingsHref = personal ? '/prywatne?tab=ustawienia' : '/settings'
  const { theme, setTheme } = useTheme()
  // Lupa w pasku szuka na liście bieżącego ekranu (np. faktury: kontrahent, NIP, numer)
  const pageSearch = usePageSearchState()
  const searchRef = useRef<HTMLInputElement>(null)
  const searchOn = !personal && !!pageSearch.placeholder
  useEffect(() => {
    if (!searchOn) return
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        const el = searchRef.current
        // Pole w pasku widać od szerokiego ekranu; węższy ekran: pole nad listą
        if (el && el.offsetParent) {
          e.preventDefault()
          el.focus()
          el.select()
        } else {
          e.preventDefault()
          focusPageSearch()
        }
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [searchOn])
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
      
      {/* Konto firmowe / prywatne (rozliczanie własnych podatków) */}
      <div className="max-md:hidden"><AccountTypeSwitcher /></div>

      {personal ? (
        <span className="hidden truncate px-1 text-sm font-medium text-muted-foreground sm:inline">Moje podatki</span>
      ) : (
        <CompanySwitcher />
      )}

      {/* 4 skróty do ulubionych kart („+ Dodaj skrót do karty”); na telefonie pasek pod nagłówkiem */}
      {!personal && <HeaderShortcuts variant="bar" className="ml-1 min-w-0 shrink overflow-hidden max-md:hidden" />}
      
      <div className="flex-1 max-md:hidden" />
      
      {/* Szukaj na liście bieżącego ekranu (tylko tam, gdzie lista się podłączyła, np. Faktury) */}
      <div className={`relative mr-2 hidden min-w-0 max-w-72 flex-1 ${searchOn ? 'lg:block' : ''}`}>
        <Search className="absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          ref={searchRef}
          type="search"
          aria-label="Szukaj na liście"
          placeholder={pageSearch.placeholder ?? 'Szukaj...'}
          value={pageSearch.query}
          onChange={e => setPageSearchQuery(e.target.value)}
          onKeyDown={e => {
            if (e.key === 'Escape') setPageSearchQuery('')
          }}
          className="h-10 w-full rounded-xl border-border/80 bg-muted/60 pl-10 pr-14 shadow-none transition-all focus-visible:bg-card"
        />
        {!pageSearch.query && <kbd className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 rounded-md border border-border bg-card px-1.5 py-0.5 font-sans text-[10px] font-semibold text-muted-foreground shadow-[0_1px_0_oklch(0.25_0.05_262/0.08)]">
          Ctrl K
        </kbd>}
      </div>
      
      {/* Telefon: na liście (np. faktury) lupa przechodzi do pola wyszukiwania listy, gdzie indziej otwiera „Więcej” z wyszukiwarką menu */}
      {!personal && (
        <Button variant="ghost" size="icon" title="Szukaj" onClick={() => (searchOn ? focusPageSearch() : window.dispatchEvent(new Event(OPEN_MORE_EVENT)))} className="h-10 w-10 rounded-xl text-muted-foreground md:hidden">
          <Search className="h-5 w-5" />
        </Button>
      )}

      {/* Czas pracy księgowej przy kliencie (liczy się sam, tylko w firmach klientów) */}
      {!personal && viewMode === 'accountant' && <AutoTimePill />}

      {/* Język programu i motyw (na telefonie w menu pod avatarem) */}
      <LanguageSwitcher className="max-xl:hidden" />
      <div className="max-xl:hidden"><ThemeToggle /></div>
      
      {/* Settings Button */}
      <Link href={settingsHref} className="hidden xl:block">
        <Button variant="ghost" size="icon" title="Ustawienia" className="rounded-xl text-muted-foreground hover:text-foreground">
          <Settings className="h-[18px] w-[18px]" />
        </Button>
      </Link>
      
      {/* Wiadomości: czerwona kropka z liczbą nowych */}
      {!personal && <div className="max-lg:hidden"><MessagesIndicator /></div>}

      {/* „Cofnij”: 10 ostatnich własnych zmian w firmie (Ctrl+Z poza polem tekstowym) */}
      {!personal && <UndoButton />}

      {/* Notifications */}
      {!personal && <CalendarPanelToggle />}
        {!personal && <NotificationsBell />}
      
      {/* User Menu */}
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" className="ml-0.5 h-10 gap-2 rounded-xl px-1 md:ml-1 md:pl-1 md:pr-2.5" title={currentUser.name}>
            <span className="flex h-8 w-8 items-center justify-center rounded-full bg-[linear-gradient(140deg,oklch(0.74_0.14_166),oklch(0.45_0.12_240))] text-[12px] font-semibold text-white shadow-[0_4px_12px_-4px_oklch(0.55_0.13_200/0.6)] ring-2 ring-background">
              {initials}
            </span>
            <span className="hidden max-w-[140px] truncate text-sm font-medium xl:inline">{currentUser.name.split(' ')[0]}</span>
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-72">
          <DropdownMenuLabel>
            <div className="flex flex-col">
              <span title={currentUser.email}>{currentUser.name}</span>
              {/* Konto firmowe: adres e-mail bieżącej firmy do przekazywania dokumentów + „Kopiuj”; prywatne: e-mail osoby */}
              <CompanyInboxMenuLabel companyId={personal ? null : activeCompany?.id ?? null} userEmail={currentUser.email} />
            </div>
          </DropdownMenuLabel>
          <DropdownMenuSeparator />
          {/* Ustawienia także w menu konta: na telefonie ikona zębatki jest ukryta */}
          <DropdownMenuItem asChild className="cursor-pointer">
            <Link href={settingsHref}>
              <Settings className="h-4 w-4 mr-2" />
              Ustawienia
            </Link>
          </DropdownMenuItem>
          {/* A- / A+: zmniejsza albo powiększa cały program (zapamiętane w tej przeglądarce) */}
          <UiScaleControl />
          {!personal && (
          <DropdownMenuItem onClick={() => window.dispatchEvent(new Event(OPEN_SHORTCUTS_EVENT))} className="cursor-pointer">
            <Star className="h-4 w-4 mr-2" />
            Skróty do kart
          </DropdownMenuItem>
          )}
          {/* Telefon: język i motyw tutaj, żeby górny pasek się mieścił */}
          <DropdownMenuSub>
            <DropdownMenuSubTrigger className="xl:hidden">
              <Languages className="h-4 w-4 mr-2" />
              Język: <span className="ml-1 font-semibold" data-no-i18n>{UI_LANGUAGES.find(l => l.code === lang)?.short}</span>
            </DropdownMenuSubTrigger>
            <DropdownMenuSubContent>
              {UI_LANGUAGES.map(l => (
                <DropdownMenuItem key={l.code} onClick={() => setLang(l.code)} className="cursor-pointer">
                  <span className="flex-1" data-no-i18n>{l.label}</span>
                  {l.code === lang && <Check className="h-4 w-4" />}
                </DropdownMenuItem>
              ))}
            </DropdownMenuSubContent>
          </DropdownMenuSub>
          <DropdownMenuSub>
            <DropdownMenuSubTrigger className="xl:hidden">
              {theme === 'dark' ? <Moon className="h-4 w-4 mr-2" /> : <Sun className="h-4 w-4 mr-2" />}
              Motyw
            </DropdownMenuSubTrigger>
            <DropdownMenuSubContent>
              <DropdownMenuItem onClick={() => setTheme('light')} className="cursor-pointer"><Sun className="h-4 w-4 mr-2" />Jasny{theme === 'light' && <Check className="ml-auto h-4 w-4" />}</DropdownMenuItem>
              <DropdownMenuItem onClick={() => setTheme('dark')} className="cursor-pointer"><Moon className="h-4 w-4 mr-2" />Ciemny{theme === 'dark' && <Check className="ml-auto h-4 w-4" />}</DropdownMenuItem>
              <DropdownMenuItem onClick={() => setTheme('system')} className="cursor-pointer"><Monitor className="h-4 w-4 mr-2" />Systemowy{theme === 'system' && <Check className="ml-auto h-4 w-4" />}</DropdownMenuItem>
            </DropdownMenuSubContent>
          </DropdownMenuSub>
          {canInvoiceSettings && !personal && (
          <DropdownMenuItem asChild className="cursor-pointer">
            <Link href="/settings/invoices">
              <ReceiptText className="h-4 w-4 mr-2" />
              Ustawienia faktur
            </Link>
          </DropdownMenuItem>
          )}
          <DropdownMenuSeparator />
          <DropdownMenuItem 
            onClick={logout}
            className="cursor-pointer text-red-600 focus:text-red-600"
          >
            <LogOut className="h-4 w-4 mr-2" />
            Wyloguj się
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
    {!personal && <HeaderShortcuts variant="strip" className="px-2.5 pb-2 md:hidden" />}
    </header>
  )
}

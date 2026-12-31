'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import {
  Briefcase,
  Check,
  ChevronsUpDown,
  ClipboardCheck,
  FlaskConical,
  LayoutDashboard,
  Shield,
  User,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { CompanyLogo } from '@/components/company/company-logo'
import { displayCompanyName } from '@/lib/company/display-name'
import { openTestAccount, openTestAccountUnlessOwn } from '@/lib/demo/test-account'
import { canUseAccountantModeIn, markViewModeSwitch, writeViewMode, type ViewMode } from '@/lib/view-mode'

type Mode = ViewMode | 'superadmin' | 'protocol'

/** Nazwy w polu „panel” menu bocznego (od 14.12.2026 jedno pole zamiast „Tryb …” + „Panel klienta”). */
const PANELS: Record<Mode, { label: string; href: string }> = {
  superadmin: { label: 'Panel superadmina', href: '/nimda' },
  accountant: { label: 'Panel księgowej', href: '/' },
  client: { label: 'Panel klienta', href: '/client' },
  protocol: { label: 'Panel protokolanta', href: '/protokolant' },
}

const MODES: Record<Mode, { label: string; hint: string; icon: typeof User }> = {
  superadmin: { label: 'Panel superadmina', hint: 'Zarządzanie platformą', icon: Shield },
  accountant: { label: 'Tryb księgowej', hint: 'Klienci, zatwierdzenia, podatki', icon: Briefcase },
  client: { label: 'Tryb użytkownika', hint: 'Panel klienta firmy', icon: User },
  protocol: { label: 'Tryb protokolanta', hint: 'Tylko protokoły dla firm, które Cię zaprosiły', icon: ClipboardCheck },
}

/**
 * Przełącznik trybów bez wylogowania: Superadmin ↔ Księgowa ↔ Użytkownik ↔ Protokolant.
 * Protokolant to osobny panel (/protokolant): ta sama osoba może być protokolantem w jednej firmie,
 * fakturzystą w innej i księgową, i przełącza się tu między tymi rolami.
 * Jeden zwarty przycisk z listą rozwijaną, więc mieści się w menu bocznym i na telefonie.
 * Pokazuje tylko tryby, do których rola z bazy (z sesji serwera) daje prawo;
 * zwykły klient ma jeden tryb, więc nic się nie wyświetla.
 * „Tryb księgowej” tylko przy firmie, w której osoba jest księgową (konto księgowe i superadmin – zawsze),
 * więc właściciel w firmie bez roli księgowej nie widzi przełącznika wcale.
 */
export function ModeSwitcher({
  role,
  userId,
  companyAccountant,
  accountantCompanyIds,
  activeCompanyId,
  protocolWriter,
  hasCompanies = true,
  current,
  onSelect,
  variant = 'sidebar',
  panelActive = false,
  showPanelLink = true,
  logo,
}: {
  role: string | null | undefined
  /** Konto superadmina w Panelu superadmina: „Tryb użytkownika” otwiera własną firmę albo testową firmę. */
  userId?: string
  /** Rola księgowej w którejś firmie, choć konto ma rolę „client”. */
  companyAccountant?: boolean
  /** Firmy, w których osoba jest księgową (z sesji). */
  accountantCompanyIds?: string[]
  /** Wybrana firma; undefined = brak kontekstu firmy (wtedy wystarczy rola księgowej gdziekolwiek). */
  activeCompanyId?: string | null
  /** Protokolant w jakiejś firmie (albo z czekającym zaproszeniem). */
  protocolWriter?: boolean
  /** Czy konto ma tryb użytkownika (firmę albo uprawnienia superadmina/księgowej). */
  hasCompanies?: boolean
  current: Mode
  /** W panelu (AppProvider) przekazujemy setViewMode; poza nim wystarczy zapis wyboru i przejście. */
  onSelect?: (mode: ViewMode) => void
  /**
   * 'panel': jedno pole w menu bocznym – klik w nazwę otwiera panel bieżącego trybu („Panel klienta” / „Panel księgowej”),
   * strzałki obok (tylko gdy jest inny tryb) rozwijają listę i przełączają tryb.
   */
  variant?: 'sidebar' | 'dark' | 'panel'
  /** variant 'panel': podświetlenie, gdy otwarty jest ten panel */
  panelActive?: boolean
  /** variant 'panel': czy osoba ma dostęp do ekranu panelu (np. Pracownik bez Panelu klienta) */
  showPanelLink?: boolean
  /** variant 'panel': małe logo firmy, a obok „Panel klienta” i nazwa firmy; klik zawsze otwiera Panel klienta */
  logo?: { src: string; company: { id: string; name: string } }
}) {
  const router = useRouter()
  const isSuperAdmin = role === 'super_admin'
  // W Trybie księgowej opcja zostaje zawsze (lista firm zawiera wtedy tylko firmy księgowej)
  const canAccountant =
    current === 'accountant' ||
    canUseAccountantModeIn(
      { role, company_accountant: companyAccountant, accountant_company_ids: accountantCompanyIds },
      activeCompanyId,
    )
  const available: Mode[] = [
    ...(isSuperAdmin ? (['superadmin'] as Mode[]) : []),
    ...(canAccountant ? (['accountant'] as Mode[]) : []),
    ...(hasCompanies || isSuperAdmin || canAccountant ? (['client'] as Mode[]) : []),
    ...(protocolWriter ? (['protocol'] as Mode[]) : []),
  ]
  // Jeden tryb: nie ma się między czym przełączać
  const canSwitch = available.length >= 2
  if (!canSwitch && variant !== 'panel') return null
  if (variant === 'panel' && !canSwitch && !showPanelLink) return null

  const enterMode = (mode: ViewMode) => {
    markViewModeSwitch(mode)
    writeViewMode(mode)
    onSelect?.(mode)
    router.push(mode === 'client' ? '/client' : '/')
  }

  const openTest = () => {
    toast.info('Otwieram testową firmę…')
    void openTestAccount().then(r => {
      if (!r.opened && r.error) toast.error(r.error)
    })
  }

  const choose = (mode: Mode) => {
    if (mode === current) {
      // Pole „panel”: wybór bieżącego trybu otwiera jego panel (klik w pole otwiera listę, nie panel)
      if (variant === 'panel' && showPanelLink) router.push(PANELS[mode].href)
      return
    }
    if (mode === 'superadmin') {
      router.push('/nimda')
      return
    }
    if (mode === 'protocol') {
      router.push('/protokolant')
      return
    }
    // Z Panelu superadmina: zamiast przypadkowej cudzej firmy (okno z powodem wejścia) – testowa firma
    if (mode === 'client' && isSuperAdmin && current === 'superadmin' && userId) {
      void openTestAccountUnlessOwn(userId).then(r => {
        if (r.opened) return
        if (r.error) toast.error(r.error)
        else enterMode(mode)
      })
      return
    }
    enterMode(mode)
  }

  const Cur = MODES[current].icon

  const list = (
    <DropdownMenuContent align="start" className="w-64">
      <DropdownMenuLabel className="text-xs text-muted-foreground">Przełącz tryb</DropdownMenuLabel>
      <DropdownMenuSeparator />
      {available.map(mode => {
        const M = MODES[mode]
        return (
          <DropdownMenuItem
            key={mode}
            onClick={() => choose(mode)}
            className="flex cursor-pointer items-center gap-2.5"
          >
            <M.icon className={cn('h-4 w-4 shrink-0', mode === 'superadmin' && 'text-amber-700 dark:text-amber-400')} />
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="font-medium">{variant === 'panel' ? PANELS[mode].label : M.label}</span>
              <span className="text-xs text-muted-foreground">{variant === 'panel' ? M.label : M.hint}</span>
            </span>
            {mode === current && <Check className="h-4 w-4 shrink-0 text-primary" />}
          </DropdownMenuItem>
        )
      })}
      {isSuperAdmin && (
        <>
          <DropdownMenuSeparator />
          <DropdownMenuItem onClick={openTest} className="flex cursor-pointer items-center gap-2.5">
            <FlaskConical className="h-4 w-4 shrink-0 text-primary" />
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="font-medium">Testowa firma</span>
              <span className="text-xs text-muted-foreground">Wszystkie moduły, fikcyjne dane</span>
            </span>
          </DropdownMenuItem>
        </>
      )}
    </DropdownMenuContent>
  )

  if (variant === 'panel') {
    const P = PANELS[current]
    const box = cn(
      'flex w-full min-w-0 items-center gap-2 rounded-xl border px-3 py-2 text-left text-sm font-medium transition-colors hover:bg-sidebar-accent',
      panelActive
        ? 'border-sidebar-primary/40 bg-sidebar-accent text-sidebar-accent-foreground'
        : 'border-sidebar-border bg-sidebar-accent text-sidebar-foreground',
    )
    const icon = (
      <LayoutDashboard
        className={cn('h-4 w-4 shrink-0', current === 'superadmin' && 'text-amber-700 dark:text-amber-400')}
      />
    )
    // Logo firmy z podpisem (samo logo nie mówiło, co otwiera): klik zawsze otwiera Panel klienta,
    // tryb zmieniają osobne strzałki obok
    if (logo && current === 'client' && showPanelLink)
      return (
        <div className={cn(box, 'gap-1 p-0', canSwitch && 'pr-1')}>
          <Link
            href={P.href}
            title={P.label}
            data-panel-logo
            className="flex min-w-0 flex-1 items-center gap-2 rounded-xl px-2 py-1"
          >
            <CompanyLogo
              src={logo.src}
              company={logo.company}
              className="h-7 min-w-7 max-w-[4.5rem] p-0.5"
              fallback={icon}
            />
            <span className="flex min-w-0 flex-1 flex-col leading-tight">
              <span className="truncate text-[13px]">{P.label}</span>
              <span data-no-i18n className="truncate text-[11px] font-normal text-sidebar-foreground/70">
                {displayCompanyName(logo.company.name)}
              </span>
            </span>
          </Link>
          {canSwitch && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button
                  type="button"
                  aria-label="Przełącz tryb"
                  title="Przełącz tryb"
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg hover:bg-white/10"
                >
                  <ChevronsUpDown className="h-3.5 w-3.5 opacity-70" />
                </button>
              </DropdownMenuTrigger>
              {list}
            </DropdownMenu>
          )}
        </div>
      )
    // Bez innego trybu: pole to zwykły link do panelu
    if (!canSwitch)
      return (
        <Link href={P.href} title={P.label} className={box}>
          {icon}
          <span className="min-w-0 flex-1 truncate">{P.label}</span>
        </Link>
      )
    // Z innym trybem: klik w DOWOLNE miejsce pola rozwija „Przełącz tryb” (bieżący tryb na liście otwiera panel)
    return (
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            aria-label={`${P.label}. Przełącz tryb`}
            title="Przełącz tryb (Panel klienta / Panel księgowej)"
            className={box}
          >
            {icon}
            <span className="min-w-0 flex-1 truncate">{P.label}</span>
            <ChevronsUpDown className="h-3.5 w-3.5 shrink-0 opacity-70" />
          </button>
        </DropdownMenuTrigger>
        {list}
      </DropdownMenu>
    )
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          aria-label={`Tryb: ${MODES[current].label}. Zmień tryb`}
          className={cn(
            'flex w-full min-w-0 items-center gap-2 rounded-xl border px-3 py-2 text-left text-sm font-medium transition-colors',
            variant === 'dark'
              ? 'border-zinc-700 bg-zinc-800/80 text-zinc-100 hover:bg-zinc-800'
              : 'border-sidebar-border bg-sidebar-accent text-sidebar-foreground hover:bg-sidebar-accent/80',
          )}
        >
          <Cur className={cn('h-4 w-4 shrink-0', current === 'superadmin' && 'text-amber-700 dark:text-amber-400')} />
          <span className="min-w-0 flex-1 truncate">{MODES[current].label}</span>
          <ChevronsUpDown className="h-3.5 w-3.5 shrink-0 opacity-60" />
        </button>
      </DropdownMenuTrigger>
      {list}
    </DropdownMenu>
  )
}

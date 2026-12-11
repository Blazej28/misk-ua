'use client'

import { useRouter } from 'next/navigation'
import { Briefcase, Check, ChevronsUpDown, ClipboardCheck, Shield, User } from 'lucide-react'
import { cn } from '@/lib/utils'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { canUseAccountantModeIn, markViewModeSwitch, writeViewMode, type ViewMode } from '@/lib/view-mode'

type Mode = ViewMode | 'superadmin' | 'protocol'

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
  companyAccountant,
  accountantCompanyIds,
  activeCompanyId,
  protocolWriter,
  hasCompanies = true,
  current,
  onSelect,
  variant = 'sidebar',
}: {
  role: string | null | undefined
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
  variant?: 'sidebar' | 'dark'
}) {
  const router = useRouter()
  const isSuperAdmin = role === 'super_admin'
  // W Trybie księgowej opcja zostaje zawsze (lista firm zawiera wtedy tylko firmy księgowej)
  const canAccountant =
    current === 'accountant' ||
    canUseAccountantModeIn({ role, company_accountant: companyAccountant, accountant_company_ids: accountantCompanyIds }, activeCompanyId)
  const available: Mode[] = [
    ...(isSuperAdmin ? (['superadmin'] as Mode[]) : []),
    ...(canAccountant ? (['accountant'] as Mode[]) : []),
    ...(hasCompanies || isSuperAdmin || canAccountant ? (['client'] as Mode[]) : []),
    ...(protocolWriter ? (['protocol'] as Mode[]) : []),
  ]
  // Jeden tryb: nie ma się między czym przełączać
  if (available.length < 2) return null

  const choose = (mode: Mode) => {
    if (mode === current) return
    if (mode === 'superadmin') {
      router.push('/nimda')
      return
    }
    if (mode === 'protocol') {
      router.push('/protokolant')
      return
    }
    markViewModeSwitch(mode)
    writeViewMode(mode)
    onSelect?.(mode)
    router.push(mode === 'client' ? '/client' : '/')
  }

  const Cur = MODES[current].icon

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
              : 'border-sidebar-border bg-sidebar-accent/50 text-sidebar-foreground hover:bg-sidebar-accent',
          )}
        >
          <Cur className={cn('h-4 w-4 shrink-0', current === 'superadmin' && 'text-amber-500')} />
          <span className="min-w-0 flex-1 truncate">{MODES[current].label}</span>
          <ChevronsUpDown className="h-3.5 w-3.5 shrink-0 opacity-60" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-60">
        <DropdownMenuLabel className="text-xs text-muted-foreground">Przełącz tryb</DropdownMenuLabel>
        <DropdownMenuSeparator />
        {available.map(mode => {
          const M = MODES[mode]
          return (
            <DropdownMenuItem key={mode} onClick={() => choose(mode)} className="flex cursor-pointer items-center gap-2.5">
              <M.icon className={cn('h-4 w-4 shrink-0', mode === 'superadmin' && 'text-amber-500')} />
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="font-medium">{M.label}</span>
                <span className="text-xs text-muted-foreground">{M.hint}</span>
              </span>
              {mode === current && <Check className="h-4 w-4 shrink-0 text-primary" />}
            </DropdownMenuItem>
          )
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

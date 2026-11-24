'use client'

import { Fragment } from 'react'
import { useRouter } from 'next/navigation'
import { Briefcase, Check, ChevronsUpDown, Eye, Shield, User } from 'lucide-react'
import { cn } from '@/lib/utils'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { canUseAccountantMode, writeClientPreview, writeViewMode, type ViewMode } from '@/lib/view-mode'

type Mode = ViewMode | 'superadmin' | 'preview'

const MODES: Record<Mode, { label: string; hint: string; icon: typeof User }> = {
  superadmin: { label: 'Panel superadmina', hint: 'Zarządzanie platformą', icon: Shield },
  accountant: { label: 'Tryb księgowej', hint: 'Klienci, zatwierdzenia, podatki', icon: Briefcase },
  client: { label: 'Tryb użytkownika', hint: 'Panel klienta firmy', icon: User },
  preview: { label: 'Podgląd jako klient', hint: 'Tak widzi aplikację Twój klient', icon: Eye },
}

/**
 * Przełącznik trybów bez wylogowania: Superadmin ↔ Księgowa ↔ Użytkownik.
 * Jeden zwarty przycisk z listą rozwijaną, więc mieści się w menu bocznym i na telefonie.
 * Pokazuje tylko tryby, do których rola z bazy (z sesji serwera) daje prawo;
 * zwykły klient ma jeden tryb, więc nic się nie wyświetla.
 */
export function ModeSwitcher({
  role,
  companyAccountant,
  current,
  onSelect,
  onPreview,
  variant = 'sidebar',
}: {
  role: string | null | undefined
  /** Rola księgowej w którejś firmie, choć konto ma rolę „client”. */
  companyAccountant?: boolean
  current: Mode
  /** W panelu (AppProvider) przekazujemy setViewMode; poza nim wystarczy zapis wyboru i przejście. */
  onSelect?: (mode: ViewMode) => void
  /** W panelu: włączenie podglądu jako klient (setClientPreview z AppProvider). */
  onPreview?: () => void
  variant?: 'sidebar' | 'dark'
}) {
  const router = useRouter()
  const isSuperAdmin = role === 'super_admin'
  const canAccountant = canUseAccountantMode(role, companyAccountant)
  if (!isSuperAdmin && !canAccountant) return null

  const available: Mode[] = [
    ...(isSuperAdmin ? (['superadmin'] as Mode[]) : []),
    ...(canAccountant ? (['accountant'] as Mode[]) : []),
    'client',
    // Podgląd pełnego panelu klienta, np. żeby pokazać aplikację klientom biura
    ...(canAccountant ? (['preview'] as Mode[]) : []),
  ]

  const choose = (mode: Mode) => {
    if (mode === current) return
    if (mode === 'superadmin') {
      router.push('/nimda')
      return
    }
    if (mode === 'preview') {
      writeViewMode('client')
      writeClientPreview(true)
      onPreview?.()
      router.push('/client')
      return
    }
    writeViewMode(mode)
    writeClientPreview(false)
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
          <Cur className={cn('h-4 w-4 shrink-0', current === 'superadmin' && 'text-amber-500', current === 'preview' && 'text-emerald-400')} />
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
            <Fragment key={mode}>
            {mode === 'preview' && <DropdownMenuSeparator />}
            <DropdownMenuItem onClick={() => choose(mode)} className="flex cursor-pointer items-center gap-2.5">
              <M.icon className={cn('h-4 w-4 shrink-0', mode === 'superadmin' && 'text-amber-500', mode === 'preview' && 'text-primary')} />
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="font-medium">{M.label}</span>
                <span className="text-xs text-muted-foreground">{M.hint}</span>
              </span>
              {mode === current && <Check className="h-4 w-4 shrink-0 text-primary" />}
            </DropdownMenuItem>
            </Fragment>
          )
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

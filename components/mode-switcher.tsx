'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { Briefcase, Shield, User } from 'lucide-react'
import { cn } from '@/lib/utils'
import { canUseAccountantMode, writeViewMode, type ViewMode } from '@/lib/view-mode'

/**
 * Przełącznik trybów bez wylogowania: Superadmin ↔ Księgowa ↔ Użytkownik.
 * Pokazuje tylko tryby, do których rola z bazy (z sesji serwera) daje prawo;
 * zwykły klient ma jeden tryb, więc nic się nie wyświetla.
 */
export function ModeSwitcher({
  role,
  current,
  onSelect,
  variant = 'sidebar',
}: {
  role: string | null | undefined
  current: ViewMode | 'superadmin'
  /** W panelu (AppProvider) przekazujemy setViewMode; poza nim wystarczy zapis wyboru i przejście. */
  onSelect?: (mode: ViewMode) => void
  variant?: 'sidebar' | 'dark'
}) {
  const router = useRouter()
  const isSuperAdmin = role === 'super_admin'
  const canAccountant = canUseAccountantMode(role)
  if (!isSuperAdmin && !canAccountant) return null

  const go = (mode: ViewMode) => {
    writeViewMode(mode)
    onSelect?.(mode)
    router.push(mode === 'client' ? '/client' : '/')
  }

  const base =
    'flex flex-1 items-center justify-center gap-1.5 rounded-lg px-2 py-1.5 text-[12px] font-medium transition-colors'
  const styles =
    variant === 'dark'
      ? { wrap: 'bg-zinc-800/80 border border-zinc-700', on: 'bg-zinc-100 text-zinc-900', off: 'text-zinc-400 hover:text-white' }
      : {
          wrap: 'bg-sidebar-accent/60 border border-sidebar-border',
          on: 'bg-sidebar text-sidebar-foreground shadow-sm',
          off: 'text-sidebar-foreground/60 hover:text-sidebar-foreground',
        }

  return (
    <div className={cn('flex gap-1 rounded-xl p-1', styles.wrap)} role="tablist" aria-label="Tryb panelu">
      {isSuperAdmin && (
        <Link
          href="/nimda"
          role="tab"
          aria-selected={current === 'superadmin'}
          className={cn(base, current === 'superadmin' ? styles.on : styles.off)}
          title="Panel superadmina"
        >
          <Shield className="h-3.5 w-3.5 text-amber-500" />
          Admin
        </Link>
      )}
      {canAccountant && (
        <button
          type="button"
          role="tab"
          aria-selected={current === 'accountant'}
          onClick={() => go('accountant')}
          className={cn(base, current === 'accountant' ? styles.on : styles.off)}
          title="Tryb księgowej"
        >
          <Briefcase className="h-3.5 w-3.5" />
          Księgowa
        </button>
      )}
      <button
        type="button"
        role="tab"
        aria-selected={current === 'client'}
        onClick={() => go('client')}
        className={cn(base, current === 'client' ? styles.on : styles.off)}
        title="Tryb użytkownika (panel klienta)"
      >
        <User className="h-3.5 w-3.5" />
        Użytkownik
      </button>
    </div>
  )
}

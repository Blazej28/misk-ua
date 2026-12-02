'use client'

import { useState } from 'react'
import { usePathname, useRouter } from 'next/navigation'
import { Building2, UserRound } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useApp } from '@/lib/context'
import { usePersonal } from '@/lib/personal/use-personal'
import { CreatePersonalDialog } from './create-personal-dialog'

export const isPersonalPath = (p: string | null | undefined) => !!p && (p === '/prywatne' || p.startsWith('/prywatne/'))

/**
 * Przełącznik u góry panelu: konto firmowe ↔ konto prywatne.
 * Bez konta prywatnego kliknięcie „Prywatne” otwiera zakładanie konta.
 */
export function AccountTypeSwitcher() {
  const pathname = usePathname()
  const router = useRouter()
  const { viewMode, userCompanies, currentUser } = useApp()
  const { account, ready } = usePersonal()
  const [createOpen, setCreateOpen] = useState(false)
  const personal = isPersonalPath(pathname)
  if (!ready && !account) return null

  const goCompany = () => {
    if (!personal) return
    // Superadmin nie ma własnych wpisów w firmach (widzi wszystkie), a lista firm może się jeszcze wczytywać:
    // „Dołącz do firmy” tylko dla zwykłego konta bez firm
    const noCompanies =
      currentUser?.role !== 'super_admin' &&
      (currentUser?.has_companies === false || (currentUser?.has_companies === undefined && userCompanies.length === 0))
    router.push(noCompanies ? '/join' : viewMode === 'client' ? '/client' : '/')
  }
  const goPersonal = () => {
    if (personal) return
    if (account) router.push('/prywatne')
    else setCreateOpen(true)
  }

  // Tryb księgowej: przełącznik niewidoczny, ale zajmuje to samo miejsce (pasek się nie przesuwa).
  // W części prywatnej zostaje widoczny, żeby dało się wrócić do firmy.
  const hidden = viewMode === 'accountant' && !personal
  const tab = hidden ? -1 : undefined

  const btn = 'flex h-7 items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium transition-colors'
  return (
    <>
      <div role="tablist" aria-label="Rodzaj konta" aria-hidden={hidden || undefined}
        className={cn(hidden && 'invisible pointer-events-none', 'flex items-center gap-0.5 rounded-xl border border-border/70 bg-muted/50 p-0.5')}>
        <button type="button" role="tab" aria-selected={!personal} tabIndex={tab} onClick={goCompany} title="Konto firmowe"
          className={cn(btn, !personal ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground')}>
          <Building2 className="h-3.5 w-3.5" /><span className="hidden xl:inline">Firma</span>
        </button>
        <button type="button" role="tab" aria-selected={personal} tabIndex={tab} onClick={goPersonal} title={account ? 'Konto prywatne' : 'Załóż konto prywatne'}
          className={cn(btn, personal ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground')}>
          <UserRound className="h-3.5 w-3.5" /><span className="hidden xl:inline">Prywatne</span>
          {!account && <span className="rounded bg-primary/15 px-1 text-[9px] font-semibold uppercase text-primary">nowe</span>}
        </button>
      </div>
      <CreatePersonalDialog open={createOpen} onOpenChange={setCreateOpen} defaultName={currentUser?.name} onCreated={() => router.push('/prywatne')} />
    </>
  )
}

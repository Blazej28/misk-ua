'use client'

import { FIN_T } from '@/lib/financing/financing-texts'

// Zakładki u góry strony, które łączą kilka ekranów w jedną pozycję menu
// (np. „Rachunki firmy” | „Wyciągi bankowe”, „Dokumenty” | „Umowy”).
// Każda zakładka to osobny adres, więc stare linki i zakładki w przeglądarce dalej działają.
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import {
  BadgeCheck,
  Banknote,
  FileSignature,
  FolderOpen,
  Landmark,
  Wallet,
  type LucideIcon,
  HandCoins,
} from 'lucide-react'
import { CASH_T } from '@/lib/cash/cash-texts'
import { LT } from '@/lib/licenses/texts'
import { IT as INSPECTION_T } from '@/lib/inspections/texts'
import { cn } from '@/lib/utils'
import { useApp } from '@/lib/context'
import { useCompanyAccess } from '@/lib/use-company-access'
import { useNavModel } from '@/components/nav/use-nav-model'
import { CLIENTS_TABS_V2 } from '@/components/nav/panel-v2'

export type PageTab = { href: string; label: string; icon?: LucideIcon; hidden?: boolean }

export function PageTabs({ tabs, label, className }: { tabs: PageTab[]; label: string; className?: string }) {
  const pathname = usePathname() ?? ''
  const shown = tabs.filter(t => !t.hidden)
  if (shown.length < 2) return null
  // Aktywna zakładka: najdłuższy adres pasujący do bieżącej strony
  const active = shown
    .map(t => t.href)
    .filter(h => pathname === h || pathname.startsWith(h + '/'))
    .sort((a, b) => b.length - a.length)[0]
  return (
    <nav
      aria-label={label}
      className={cn('-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1 [scrollbar-width:none] print:hidden', className)}
    >
      {shown.map(t => {
        const on = t.href === active
        const Icon = t.icon
        return (
          <Link
            key={t.href}
            href={t.href}
            aria-current={on ? 'page' : undefined}
            className={cn(
              'flex shrink-0 items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-[13px] font-medium transition-colors',
              on
                ? 'border-primary bg-primary text-primary-foreground'
                : 'border-border bg-background text-muted-foreground hover:bg-muted hover:text-foreground',
            )}
          >
            {Icon && <Icon className="h-3.5 w-3.5" />}
            {t.label}
          </Link>
        )
      })}
    </nav>
  )
}

/** „Rachunki firmy” | „Wyciągi bankowe” | „Kasa” – w menu jest jedna pozycja „Rachunki firmy”. */
export function BankPageTabs({ className }: { className?: string }) {
  return (
    <PageTabs
      label="Rachunki firmy"
      className={className}
      tabs={[
        { href: '/invoices/bank/accounts', label: 'Rachunki firmy', icon: Wallet },
        { href: '/invoices/bank', label: 'Wyciągi bankowe', icon: Landmark },
        { href: '/invoices/bank/kasa', label: CASH_T.tab, icon: Banknote },
        { href: '/invoices/bank/pozyczki', label: FIN_T.tab, icon: HandCoins },
      ]}
    />
  )
}

/** „Moje dokumenty” | „Umowy” | „Licencje” | „Kontrola z urzędu” – w menu jedna pozycja „Moje dokumenty”. Pracownik (tylko swoje dokumenty) nie ma Umów, Licencji ani Kontroli. */
export function DocumentsPageTabs({ className }: { className?: string }) {
  const { activeCompany, viewMode } = useApp()
  const access = useCompanyAccess(activeCompany?.id)
  const accountant = viewMode === 'accountant'
  return (
    <PageTabs
      label="Dokumenty"
      className={className}
      tabs={[
        { href: '/client/documents', label: accountant ? 'Dokumenty firmy' : 'Moje dokumenty', icon: FolderOpen },
        { href: '/client/contracts', label: 'Umowy', icon: FileSignature, hidden: !access || !!access.ownOnly },
        { href: '/client/licenses', label: LT.tab, icon: BadgeCheck, hidden: !access || !!access.ownOnly },
        { href: '/client/kontrole', label: INSPECTION_T.tab, icon: Landmark, hidden: !access || !!access.ownOnly },
      ]}
    />
  )
}

/**
 * „Klienci” w Panelu biura (od 17.12.2026): Lista | Statusy | KSeF | ZUS | Podatki do wysłania | JPK i UPO | Formy opodatkowania.
 * W menu jest jedna pozycja „Klienci”; zakładki tylko w Trybie księgowej (w Trybie użytkownika /companies to „Moje firmy”).
 */
export function ClientsPageTabs({ className }: { className?: string }) {
  const nav = useNavModel()
  if (nav.viewMode !== 'accountant' || !CLIENTS_TABS_V2) return null
  return (
    <PageTabs
      label="Klienci"
      className={className}
      tabs={nav.clientsTabs.map(t => ({ href: t.href, label: t.title, icon: t.icon }))}
    />
  )
}

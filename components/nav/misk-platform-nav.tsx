'use client'

import Link from 'next/link'
import { usePathname, useRouter } from 'next/navigation'
import { useEffect } from 'react'
import {
  BarChart3,
  Gauge,
  Brain,
  Building2,
  Landmark,
  Mail,
  Package,
  PieChart,
  Receipt,
  Server,
  Users,
  type LucideIcon,
} from 'lucide-react'
import {
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
} from '@/components/ui/sidebar'
import { MailNavEntry } from '@/components/mail/mail-nav-tree'

interface NavLink {
  href: string
  title: string
  icon: LucideIcon
}

/**
 * Sprawy programu MiSK. Ekrany otwierają się w jasnym panelu (/misk/…), w tym samym menu.
 * To jest praca firmy MiSK (obsługa programu), a nie superadmina: bez wglądu w dane firm.
 */
const PROGRAM_LINKS: NavLink[] = [
  { href: '/misk/centrum', title: 'Centrum dowodzenia', icon: Gauge },
  { href: '/misk/obsluga', title: 'Klienci i biura', icon: Landmark },
  { href: '/misk/obsluga?tab=packages', title: 'Pakiety i faktury', icon: Package },
  { href: '/misk/obsluga?tab=margins', title: 'Koszty i marże', icon: PieChart },
  { href: '/misk/rozliczenia', title: 'Stawki i rozliczenia', icon: Receipt },
  { href: '/misk/zuzycie-firm', title: 'Zużycie firm', icon: BarChart3 },
  { href: '/misk/koszt-miski', title: 'Koszt MiSKi', icon: Brain },
  { href: '/misk/infrastruktura', title: 'Serwery i bazy', icon: Server },
  { href: '/misk/prowizja-biur', title: 'Opłata biur (11%)', icon: Building2 },
  { href: '/misk/obsluga?tab=people', title: 'Administratorzy MiSK', icon: Users },
]

const labelCls = 'px-3 text-[10.5px] font-semibold uppercase tracking-[0.16em] text-sidebar-foreground/45'

/** Menu firmy „MiSK” (miejsce pracy właściciela programu): sprawy programu i poczta kontakt@. */
export function MiskPlatformNav() {
  const pathname = usePathname()
  const router = useRouter()
  // Firma „MiSK” nie ma pulpitu firmy (faktury, KPiR, bank): strona startowa to „Klienci i biura”
  useEffect(() => {
    if (pathname === '/client' || pathname === '/') router.replace('/misk/obsluga')
  }, [pathname, router])

  return (
    <SidebarGroup>
      <SidebarGroupLabel className={labelCls}>Program MiSK</SidebarGroupLabel>
      <SidebarGroupContent>
        <SidebarMenu className="gap-1">
          {PROGRAM_LINKS.map(item => (
            <SidebarMenuItem key={item.href}>
              <SidebarMenuButton
                asChild
                className="nav-item"
                isActive={!item.href.includes('?') && item.href !== '/misk/obsluga' && pathname === item.href}
              >
                <Link href={item.href}>
                  <item.icon className="h-4 w-4" />
                  <span className="flex-1 truncate">{item.title}</span>
                </Link>
              </SidebarMenuButton>
            </SidebarMenuItem>
          ))}
          <MailNavEntry title="Poczta" icon={Mail} />
        </SidebarMenu>
      </SidebarGroupContent>
    </SidebarGroup>
  )
}

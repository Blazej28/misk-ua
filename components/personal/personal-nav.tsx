'use client'

import Link from 'next/link'
import { usePathname, useSearchParams } from 'next/navigation'
import { AtSign, FileSignature, FolderUp, History, Landmark, Settings, Sparkles, UserCheck } from 'lucide-react'
import { SidebarGroup, SidebarGroupContent, SidebarGroupLabel, SidebarMenu, SidebarMenuButton, SidebarMenuItem } from '@/components/ui/sidebar'

export const PERSONAL_TABS = [
  { id: 'zeznanie', title: 'Moje zeznanie', icon: FileSignature },
  { id: 'miska', title: 'Zapytaj MiSKĘ', icon: Sparkles },
  { id: 'dokumenty', title: 'Dokumenty i UPO', icon: FolderUp },
  { id: 'historia', title: 'Historia zeznań', icon: History },
  { id: 'urzad', title: 'e-Urząd Skarbowy', icon: Landmark },
  { id: 'ksiegowa', title: 'Moja księgowa', icon: UserCheck },
  { id: 'ustawienia', title: 'Налаштування', icon: Settings },
] as const
/** Zakładki dostępne dla księgowej, która otwiera konto klienta. */
export const ADVISOR_TABS: readonly PersonalTabId[] = ['zeznanie', 'dokumenty', 'historia']
type PersonalTabId = (typeof PERSONAL_TABS)[number]['id']
export type PersonalTab = (typeof PERSONAL_TABS)[number]['id']

/** Menu boczne konta prywatnego. */
export function PersonalNav() {
  const tab = useSearchParams()?.get('tab') ?? 'zeznanie'
  const pathname = usePathname()
  const onMail = pathname === '/prywatne/poczta'
  return (
    <SidebarGroup>
      <SidebarGroupLabel className="px-3 text-[10.5px] font-semibold uppercase tracking-[0.16em] text-sidebar-foreground/45">
        Konto prywatne
      </SidebarGroupLabel>
      <SidebarGroupContent>
        <SidebarMenu className="gap-1">
          {PERSONAL_TABS.map(t => (
            <SidebarMenuItem key={t.id}>
              <SidebarMenuButton asChild isActive={!onMail && tab === t.id} className="nav-item">
                <Link href={`/prywatne?tab=${t.id}`}>
                  <t.icon className="h-4 w-4" />
                  <span className="flex-1 truncate">{t.title}</span>
                </Link>
              </SidebarMenuButton>
            </SidebarMenuItem>
          ))}
          {/* Prywatne skrzynki e-mail (osobna strona, nie zakładka) */}
          <SidebarMenuItem>
            <SidebarMenuButton asChild isActive={onMail} className="nav-item">
              <Link href="/prywatne/poczta">
                <AtSign className="h-4 w-4" />
                <span className="flex-1 truncate">Poczta</span>
              </Link>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarGroupContent>
    </SidebarGroup>
  )
}

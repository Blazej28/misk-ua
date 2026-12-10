'use client'

// AppSidebar v2 - with dynamic badges from data store
import Image from 'next/image'
import { MiskLogo } from '@/components/brand/misk-logo'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { Suspense, useEffect, useState } from 'react'
import { BookCopy, CalendarClock, FileCheck2, Scale, FileBarChart, BookOpen, Building, Car, FileSignature, FileStack, FolderKanban,
  BarChart3,
  LayoutDashboard,
  FileText,
  FolderOpen,
  Globe,
  CalendarDays,
  ClipboardList,
  MessageSquare,
  CheckSquare,
  Users,
  Receipt,
  Archive,
  History,
  Settings,
  HelpCircle,
  Building2,
  Link2,
  Bot,
  Phone,
  Calculator,
  Plug,
  Shield,
  Users2,
  FileDown,
  Repeat,
  Landmark,
  Wallet,
  FileSpreadsheet,
  Package,
  Warehouse,
  ListChecks,
  ChevronRight,
  EyeOff,
  Mail,
  Sparkles,
  type LucideIcon,
  ClipboardCheck,
} from 'lucide-react'
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSub,
  SidebarMenuSubButton,
  SidebarMenuSubItem,
  SidebarSeparator,
} from '@/components/ui/sidebar'
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '@/components/ui/collapsible'
import { useAuth } from '@/lib/auth'
import { useApp } from '@/lib/context'
import { refreshUnreadMessages, useUnreadMessages } from '@/lib/messages/unread-store'
import { ModeSwitcher } from '@/components/mode-switcher'
import { isPersonalPath } from '@/components/personal/account-type-switcher'
import { PersonalNav } from '@/components/personal/personal-nav'
import { MailNavEntry } from '@/components/mail/mail-nav-tree'
import { CompanyLogoBadge } from '@/components/company/company-logo-badge'
import { moduleOn, useCompanyAccess } from '@/lib/use-company-access'
import { moduleForPath } from '@/lib/modules'
import { DemoWishlistNav } from '@/components/demo/demo-wishlist-nav'
import { accountingScope, scopeForPath } from '@/lib/tax-forms'
import type { ViewArea } from '@/lib/team'
import { canUseSiMsk } from '@/lib/si-msk/scope'
import { Avatar, AvatarFallback } from '@/components/ui/avatar'
import { Badge } from '@/components/ui/badge'
import { useNavModel } from '@/components/nav/use-nav-model'
import { SidebarScrollHint } from '@/components/nav/sidebar-scroll-hint'
import { PanelV2SidebarNav, PanelVersionSwitch } from '@/components/nav/panel-v2-nav'
import { PANEL_V1_AVAILABLE } from '@/components/nav/use-panel-version'

export function AppSidebar() {
  const pathname = usePathname()
  const { currentUser, viewMode, setViewMode, activeCompany } = useApp()
  const {
    getInitials, accountantTopItems, accountantNavGroups, activeAccountantHref, activeAccountantGroupId, hiddenScopeItems,
    clientSidebarEntries, activeClientHref, activeClientGroupId,
    panelVersion, setPanelVersion, panelV2, v2,
  } = useNavModel()

  // Grupa z bieżącą stroną otwiera się sama; pozostałe użytkownik rozwija ręcznie
  const activeGroupId = viewMode === 'accountant' ? activeAccountantGroupId : activeClientGroupId
  const [openClientGroups, setOpenClientGroups] = useState<string[]>(
    activeGroupId ? [activeGroupId] : [],
  )
  useEffect(() => {
    if (!activeGroupId) return
    setOpenClientGroups(prev =>
      prev.includes(activeGroupId) ? prev : [...prev, activeGroupId],
    )
  }, [activeGroupId])
  const toggleClientGroup = (id: string, open: boolean) => {
    setOpenClientGroups(prev =>
      open ? (prev.includes(id) ? prev : [...prev, id]) : prev.filter(g => g !== id),
    )
    // Grupa na dole menu (np. Kadry i płace) rozwijała się poza widocznym obszarem i wyglądało,
    // jakby kliknięcie nic nie robiło. Po rozwinięciu przewijamy menu tak, żeby było widać jej pozycje.
    if (open && typeof window !== 'undefined') {
      window.setTimeout(() => {
        document
          .querySelector(`[data-nav-group="${id}"]`)
          ?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
      }, 60)
    }
  }

  return (
    <Sidebar className="border-r-0 dashboard-sidebar">
      <SidebarHeader className="px-4 pt-5 pb-5">
        <Link href={isPersonalPath(pathname) ? '/prywatne' : viewMode === 'client' ? '/client' : '/'} className="flex items-center gap-3 group">
          {/* Zwinięte menu (same ikony): sama twarz MiSKI; rozwinięte: logo MiSK w wersji na ciemne tło */}
          <div className="relative hidden h-8 w-8 shrink-0 overflow-hidden rounded-lg bg-white group-data-[collapsible=icon]:block">
            <Image
              src="/images/logo.webp"
              alt="MiSKA – Моя Інтерактивна Супер Бухгалтерка AI"
              fill
              className="object-cover"
            />
          </div>
          <MiskLogo tone="dark" priority className="sidebar-brand-text w-full max-w-[13rem] group-data-[collapsible=icon]:hidden transition-transform duration-300 group-hover:scale-[1.02]" />
        </Link>
        {/* Na koncie prywatnym nic nie przypomina firmy: bez logo firmy i bez przełącznika trybów */}
        {!isPersonalPath(pathname) && <CompanyLogoBadge companyId={activeCompany?.id} companyName={activeCompany?.name} />}
      </SidebarHeader>
      
      <SidebarContent>
        {/* Przełącznik trybów: Superadmin / Księgowa / Użytkownik (tylko tryby, do których konto ma prawo) */}
        {!isPersonalPath(pathname) && <SidebarGroup className="pb-0">
          <ModeSwitcher role={currentUser?.role} companyAccountant={currentUser?.company_accountant} protocolWriter={currentUser?.protocol_writer} current={viewMode} onSelect={setViewMode} />
        </SidebarGroup>}
        {isPersonalPath(pathname) && <Suspense fallback={null}><PersonalNav /></Suspense>}

        {PANEL_V1_AVAILABLE && viewMode === 'accountant' && !isPersonalPath(pathname) && (
          <SidebarGroup className="pb-0">
            <PanelVersionSwitch version={panelVersion} onChange={setPanelVersion} />
          </SidebarGroup>
        )}
        {panelV2 && !isPersonalPath(pathname) && (
          <Suspense fallback={null}>
            <PanelV2SidebarNav v2={v2} formHidden={hiddenScopeItems} />
          </Suspense>
        )}

        {viewMode === 'accountant' && !panelV2 && !isPersonalPath(pathname) && (
          <SidebarGroup>
            <SidebarGroupLabel className="px-3 text-[10.5px] font-semibold uppercase tracking-[0.16em] text-sidebar-foreground/45">
              Biuro rachunkowe
            </SidebarGroupLabel>
            <SidebarGroupContent>
              <SidebarMenu className="gap-1">
                {accountantTopItems.map((item) => item.href === '/poczta' ? (
                  <MailNavEntry key={item.href} title={item.title} icon={item.icon} />
                ) : (
                  <SidebarMenuItem key={item.href}>
                    <SidebarMenuButton asChild isActive={item.href === activeAccountantHref} className="nav-item">
                      <Link href={item.href}>
                        <item.icon className="h-4 w-4" />
                        <span className="flex-1 truncate">{item.title}</span>
                        {item.badge ? (
                          <Badge variant="secondary" className="bg-red-600 text-white text-xs px-1.5 py-0.5 min-w-[20px] justify-center">
                            {item.badge}
                          </Badge>
                        ) : null}
                      </Link>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                ))}
                {accountantNavGroups.map((group) => {
                  const isOpen = openClientGroups.includes(group.id)
                  const hasActive = group.id === activeAccountantGroupId
                  return (
                    <Collapsible
                      key={group.id}
                      asChild
                      open={isOpen}
                      onOpenChange={(open) => toggleClientGroup(group.id, open)}
                    >
                      <SidebarMenuItem data-nav-group={group.id}>
                        <CollapsibleTrigger asChild>
                          <SidebarMenuButton
                            className="nav-item nav-group"
                            data-has-active={hasActive || isOpen ? 'true' : undefined}
                          >
                            <group.icon className="h-4 w-4" />
                            <span className="flex-1 truncate">{group.title}</span>
                            <ChevronRight
                              className={`h-4 w-4 shrink-0 transition-transform duration-200 ${isOpen ? 'rotate-90' : ''}`}
                            />
                          </SidebarMenuButton>
                        </CollapsibleTrigger>
                        <CollapsibleContent>
                          <SidebarMenuSub className="nav-sub">
                            {group.items.map((item) => (
                              <SidebarMenuSubItem key={item.href}>
                                <SidebarMenuSubButton asChild isActive={item.href === activeAccountantHref} className="nav-subitem">
                                  <Link href={item.href}>
                                    <item.icon className="h-4 w-4" />
                                    <span>{item.title}</span>
                                  </Link>
                                </SidebarMenuSubButton>
                              </SidebarMenuSubItem>
                            ))}
                          </SidebarMenuSub>
                        </CollapsibleContent>
                      </SidebarMenuItem>
                    </Collapsible>
                  )
                })}
                {/* Działy księgowości, które nie dotyczą formy wybranej firmy (np. KPiR w spółce z o.o.) – zwinięte na dole */}
                {hiddenScopeItems.length > 0 && (
                  <Collapsible
                    asChild
                    open={openClientGroups.includes('acc-form-hidden')}
                    onOpenChange={(open) => toggleClientGroup('acc-form-hidden', open)}
                  >
                    <SidebarMenuItem data-nav-group="acc-form-hidden">
                      <CollapsibleTrigger asChild>
                        <SidebarMenuButton className="nav-item nav-group opacity-70" title="Menu pokazuje działy pasujące do formy prawnej, opodatkowania i VAT firmy">
                          <EyeOff className="h-4 w-4" />
                          <span className="flex-1 truncate">Nie dotyczy tej firmy ({hiddenScopeItems.length})</span>
                          <ChevronRight className={`h-4 w-4 shrink-0 transition-transform duration-200 ${openClientGroups.includes('acc-form-hidden') ? 'rotate-90' : ''}`} />
                        </SidebarMenuButton>
                      </CollapsibleTrigger>
                      <CollapsibleContent>
                        <SidebarMenuSub className="nav-sub">
                          {hiddenScopeItems.map((item) => (
                            <SidebarMenuSubItem key={item.href}>
                              <SidebarMenuSubButton asChild className="nav-subitem opacity-70">
                                <Link href={item.href}>
                                  <item.icon className="h-4 w-4" />
                                  <span>{item.title}</span>
                                </Link>
                              </SidebarMenuSubButton>
                            </SidebarMenuSubItem>
                          ))}
                        </SidebarMenuSub>
                      </CollapsibleContent>
                    </SidebarMenuItem>
                  </Collapsible>
                )}
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
        )}

        {viewMode === 'client' && !isPersonalPath(pathname) && (
          <SidebarGroup>
            <SidebarGroupLabel className="px-3 text-[10.5px] font-semibold uppercase tracking-[0.16em] text-sidebar-foreground/45">
              Panel klienta
            </SidebarGroupLabel>
            <SidebarGroupContent>
              <SidebarMenu className="gap-1">
                {clientSidebarEntries.map((entry) => {
                  if (entry.kind === 'item') {
                    const item = entry.item
                    // Poczta rozwija się w menu: skrzynki i foldery (Odebrane, Wysłane…) zamiast panelu na stronie
                    if (item.href === '/poczta') return <MailNavEntry key={item.href} title={item.title} icon={item.icon} />
                    return (
                  <SidebarMenuItem key={item.href}>
                    <SidebarMenuButton
                      asChild
                      isActive={item.href === activeClientHref}
                      className="nav-item"
                    >
                      <Link href={item.href}>
                        <item.icon className="h-4 w-4" />
                        <span className="flex-1 truncate">{item.title}</span>
                        {item.badge ? (
                          <Badge variant="secondary" className="bg-red-600 text-white text-xs px-1.5 py-0.5 min-w-[20px] justify-center">
                            {item.badge}
                          </Badge>
                        ) : null}
                      </Link>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                    )
                  }
                  const group = entry.group
                  const isOpen = openClientGroups.includes(group.id)
                  const hasActive = group.id === activeClientGroupId
                  return (
                    <Collapsible
                      key={group.id}
                      asChild
                      open={isOpen}
                      onOpenChange={(open) => toggleClientGroup(group.id, open)}
                    >
                      <SidebarMenuItem data-nav-group={group.id}>
                        <CollapsibleTrigger asChild>
                          <SidebarMenuButton
                            className="nav-item nav-group"
                            data-has-active={hasActive || isOpen ? 'true' : undefined}
                          >
                            <group.icon className="h-4 w-4" />
                            <span className="flex-1 truncate">{group.title}</span>
                            <ChevronRight
                              className={`h-4 w-4 shrink-0 transition-transform duration-200 ${isOpen ? 'rotate-90' : ''}`}
                            />
                          </SidebarMenuButton>
                        </CollapsibleTrigger>
                        <CollapsibleContent>
                          <SidebarMenuSub className="nav-sub">
                            {group.items.map((item) => (
                              <SidebarMenuSubItem key={item.href}>
                                <SidebarMenuSubButton
                                  asChild
                                  isActive={item.href === activeClientHref}
                                  className="nav-subitem"
                                >
                                  <Link href={item.href}>
                                    <item.icon className="h-4 w-4" />
                                    <span>{item.title}</span>
                                  </Link>
                                </SidebarMenuSubButton>
                              </SidebarMenuSubItem>
                            ))}
                          </SidebarMenuSub>
                        </CollapsibleContent>
                      </SidebarMenuItem>
                    </Collapsible>
                  )
                })}
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
        )}
        {viewMode === 'client' && !isPersonalPath(pathname) && activeCompany?.is_demo && (
          <Suspense fallback={null}>
            <DemoWishlistNav companyId={activeCompany.id} />
          </Suspense>
        )}
        {/* Pasek przewijania bywa niewidoczny (Safari na Macu): strzałka „Więcej poniżej”, gdy pod spodem są pozycje */}
        <SidebarScrollHint />
      </SidebarContent>
      
      <SidebarFooter className="p-3">
        <div className="rounded-2xl border border-white/[0.08] bg-white/[0.045] p-3 shadow-[inset_0_1px_0_oklch(1_0_0/0.06)] backdrop-blur">
          <div className="flex items-center gap-3">
            <Avatar className="h-10 w-10 ring-2 ring-white/10">
              <AvatarFallback className="bg-[linear-gradient(140deg,oklch(0.74_0.14_166),oklch(0.50_0.12_200))] text-[13px] font-semibold text-white">
                {getInitials(currentUser.name)}
              </AvatarFallback>
            </Avatar>
            <div className="flex flex-col flex-1 min-w-0">
              <span className="text-sm font-semibold text-sidebar-foreground truncate">
                {currentUser.name}
              </span>
              <span className="text-xs text-sidebar-foreground/55 truncate">
                {currentUser.email}
              </span>
            </div>
          </div>
          <Link
            href="/help"
            className="mt-3 flex items-center gap-2 rounded-lg px-2 py-1.5 text-xs font-medium text-sidebar-foreground/65 transition-colors hover:bg-white/[0.06] hover:text-sidebar-foreground"
          >
            <HelpCircle className="h-3.5 w-3.5" />
            Pomoc i wsparcie
          </Link>
          <p className="mt-1 flex flex-wrap gap-x-2 gap-y-0.5 px-2 text-[11px] text-sidebar-foreground/45">
            <Link href="/regulamin" target="_blank" className="hover:text-sidebar-foreground hover:underline">Regulamin</Link>
            <span aria-hidden>·</span>
            <Link href="/polityka-prywatnosci" target="_blank" className="hover:text-sidebar-foreground hover:underline">Prywatność</Link>
            <span aria-hidden>·</span>
            <Link href="/umowa-powierzenia" target="_blank" className="hover:text-sidebar-foreground hover:underline">Umowa powierzenia</Link>
          </p>
        </div>
      </SidebarFooter>
    </Sidebar>
  )
}

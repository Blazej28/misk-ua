'use client'

// AppSidebar v2 - with dynamic badges from data store
import Image from 'next/image'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useEffect, useState } from 'react'
import { BookCopy, CalendarClock, FileCheck2, Scale, FileBarChart, BookOpen, Building, Car, FileSignature, FileStack, FolderKanban,
  BarChart3,
  LayoutDashboard,
  FileText,
  FolderOpen,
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
  Bell,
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
  ChevronRight,
  Mail,
  Sparkles,
  Lock,
  type LucideIcon,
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
import { useApp } from '@/lib/context'
import { refreshUnreadMessages, useUnreadMessages } from '@/lib/messages/unread-store'
import { ModeSwitcher } from '@/components/mode-switcher'
import { CompanyLogoBadge } from '@/components/company/company-logo-badge'
import { moduleOn, useCompanyAccess } from '@/lib/use-company-access'
import { moduleForPath } from '@/lib/modules'
import { accountingScope, scopeForPath } from '@/lib/tax-forms'
import type { ViewArea } from '@/lib/team'
import { canUseSiMsk } from '@/lib/si-msk/scope'
import { Avatar, AvatarFallback } from '@/components/ui/avatar'
import { Badge } from '@/components/ui/badge'
import { toast } from 'sonner'

export function AppSidebar() {
  const pathname = usePathname()
  const { currentUser, viewMode, setViewMode, clientPreview, setClientPreview, activeCompany, activeRole, userCompanies } = useApp()
  
  // Nieprzeczytane wiadomości + dokumenty do mojego podpisu w wybranej firmie (wspólny licznik z nagłówkiem)
  const messageCounts = useUnreadMessages(activeCompany?.id)
  useEffect(() => {
    refreshUnreadMessages()
  }, [pathname])
  const messageBadge = messageCounts && messageCounts.unread + messageCounts.to_sign > 0 ? messageCounts.unread + messageCounts.to_sign : null

  const getInitials = (name: string) => {
    return name.split(' ').map(n => n[0]).join('').toUpperCase()
  }
  
  // Check if user has accountant role
  const isAccountant = activeRole === 'accountant' || activeRole === 'accountant_admin' || activeRole === 'super_admin'
  // Check if user has admin rights (can manage users and settings)
  const isAdmin = activeRole === 'owner' || activeRole === 'super_admin' || activeRole === 'accountant_admin' || activeRole === 'company_owner' || activeRole === 'company_admin'
  
  // Zakres księgowości wg formy prawnej i opodatkowania wybranej firmy (JDG nie widzi planu kont i CIT, sp. z o.o. – KPiR)
  const scope = accountingScope(activeCompany)
  const kpirTitle = !scope.known ? 'KPiR i ewidencja ryczałtu' : scope.ryczalt ? 'Ewidencja przychodów (ryczałt)' : 'KPiR'
  const scopeVisible = (href: string) => {
    if (href === '/checklists') return !scope.known || !scope.cit
    const need = scopeForPath(href)
    return !need || scope[need]
  }

  // Menu księgowej: najczęstsze pozycje na górze, reszta w rozwijanych grupach (jak u klienta)
  type AccountantNavItem = { title: string; icon: LucideIcon; href: string; badge?: number | null }
  const accountantTopItems: AccountantNavItem[] = [
    { title: 'Panel księgowej', icon: LayoutDashboard, href: '/' },
    { title: 'Moi klienci', icon: Building2, href: '/companies' },
    { title: 'Kalendarz terminów', icon: CalendarClock, href: '/kalendarz' },
    { title: 'Rozliczenie miesiąca', icon: Calculator, href: '/rozliczenie' },
    { title: 'Faktury z KSeF', icon: FileDown, href: '/ksef' },
    { title: 'Wiadomości', icon: Mail, href: '/messages', badge: messageBadge },
  ]
  const allAccountantNavGroups: { id: string; title: string; icon: LucideIcon; items: AccountantNavItem[] }[] = [
    {
      id: 'acc-docs',
      title: 'Dokumenty',
      icon: FolderOpen,
      items: [
        { title: 'Dokumenty firmy', icon: FolderOpen, href: '/client/documents' },
        { title: 'Wszystkie dokumenty', icon: Archive, href: '/all-documents' },
        { title: 'Do zatwierdzenia', icon: CheckSquare, href: '/approvals' },
        { title: 'Checklisty JDG', icon: ClipboardList, href: '/checklists' },
      ],
    },
    {
      id: 'acc-fin',
      title: 'Faktury i podatki',
      icon: FileText,
      items: [
        { title: 'Faktury', icon: FileText, href: '/invoices' },
        { title: 'Projekty', icon: FolderKanban, href: '/invoices/projects' },
        { title: 'Wyciągi bankowe', icon: Landmark, href: '/invoices/bank' },
        { title: 'Rejestry VAT i JPK', icon: FileSpreadsheet, href: '/invoices/vat' },
        { title: 'VAT-UE, VAT-27, złe długi', icon: FileCheck2, href: '/invoices/vat/informacje' },
        { title: 'Zobowiązania podatkowe', icon: Receipt, href: '/tax-obligations' },
      ],
    },
    {
      id: 'acc-books',
      title: 'Księgowość',
      icon: BookOpen,
      items: [
        { title: kpirTitle, icon: BookOpen, href: '/ksiegi' },
        { title: 'Środki trwałe i WNiP', icon: Building, href: '/ksiegi/srodki-trwale' },
        { title: 'Roczne PIT', icon: FileSignature, href: '/pit-roczne' },
        { title: 'Pełna księgowość: plan kont, dziennik', icon: BookCopy, href: '/ksiegowosc' },
        { title: 'Rozrachunki i windykacja', icon: Scale, href: '/ksiegowosc/rozrachunki' },
        { title: scope.known && !scope.cit ? 'Sprawozdania i zamknięcie roku' : 'Sprawozdania, CIT, zamknięcie roku', icon: FileBarChart, href: '/ksiegowosc/sprawozdania' },
      ],
    },
    {
      id: 'acc-com',
      title: 'Komunikacja',
      icon: MessageSquare,
      items: [
        { title: 'Powiadomienia', icon: Bell, href: '/client/notifications' },
        { title: 'WhatsApp', icon: MessageSquare, href: '/whatsapp' },
        { title: 'Centrum AI', icon: Bot, href: '/ai-center' },
        { title: 'MiSKA', icon: Sparkles, href: '/si-msk' },
      ],
    },
    {
      id: 'acc-hr',
      title: 'Kadry i płace',
      icon: Users2,
      items: [
        { title: 'Kadry', icon: Users2, href: '/hr' },
        { title: 'Pracownicy', icon: Users, href: '/hr/employees' },
        { title: 'Umowy', icon: FileText, href: '/hr/contracts' },
        { title: 'Listy obecności i rachunki', icon: ClipboardList, href: '/hr/attendance' },
        { title: 'Nieobecności', icon: CalendarDays, href: '/hr/absences' },
        { title: 'Płace', icon: Receipt, href: '/hr/payroll' },
        { title: 'Deklaracje PIT-11, PIT-4R', icon: FileStack, href: '/hr/deklaracje' },
        { title: 'Dokumenty kadrowe', icon: FolderOpen, href: '/hr/documents' },
      ],
    },
  ]
  // Moduły dodatkowe wyłączone w wybranej firmie znikają z menu (Ustawienia programu → Moduły)
  const moduleAccess = useCompanyAccess(activeCompany?.id)
  const moduleVisible = (href: string) => {
    const m = moduleForPath(href)
    return !m || moduleOn(moduleAccess, m)
  }
  const accountantNavGroups = allAccountantNavGroups
    .map(group => ({ ...group, items: group.items.filter(item => moduleVisible(item.href) && scopeVisible(item.href)) }))
    .filter(group => group.items.length > 0)
  // Podświetlamy jedną pozycję: najdłuższy adres pasujący do bieżącej strony (także podstrony)
  const activeAccountantHref = [...accountantTopItems, ...accountantNavGroups.flatMap(g => g.items)]
    .map(item => item.href)
    .filter(href => pathname === href || (href !== '/' && pathname.startsWith(href + '/')))
    .sort((a, b) => b.length - a.length)[0]
  const activeAccountantGroupId = accountantNavGroups.find(g => g.items.some(i => i.href === activeAccountantHref))?.id

  // Menu klienta: kilka stałych pozycji na górze, reszta w rozwijanych grupach
  // area: obszar, do którego trzeba mieć dostęp (brak = widzi każdy członek firmy)
  type ClientNavItem = { title: string; icon: LucideIcon; href: string; area?: ViewArea; badge?: number | null; siMsk?: boolean }
  type ClientNavGroup = { id: string; title: string; icon: LucideIcon; items: ClientNavItem[] }

  const clientTopItems: ClientNavItem[] = [
    { title: 'Panel klienta', icon: LayoutDashboard, href: '/client', area: 'accounting' },
    { title: 'Zestawienia', icon: BarChart3, href: '/client/reports', area: 'reports' },
    { title: 'Powiadomienia', icon: Bell, href: '/client/notifications' },
    // Wiadomości z plikami (np. do podpisu): dla każdej roli w firmie
    { title: 'Wiadomości', icon: Mail, href: '/messages', badge: messageBadge },
    // MiSKA: tylko Właściciel i Księgowa (serwer sprawdza to samo)
    { title: 'MiSKA', icon: Sparkles, href: '/si-msk', siMsk: true },
  ]

  const allClientNavGroups: ClientNavGroup[] = [
    {
      id: 'invoices',
      title: 'Faktury i sprzedaż',
      icon: FileText,
      items: [
        { title: 'Faktury', icon: FileText, href: '/invoices', area: 'invoices' },
        { title: 'Faktury cykliczne', icon: Repeat, href: '/invoices/recurring', area: 'invoices' },
        { title: 'Projekty', icon: FolderKanban, href: '/invoices/projects', area: 'invoices' },
        { title: 'Produkty i usługi', icon: Package, href: '/invoices/products', area: 'invoices' },
        { title: 'Magazyn', icon: Warehouse, href: '/invoices/warehouse', area: 'invoices' },
      ],
    },
    {
      id: 'documents',
      title: 'Dokumenty i księgowość',
      icon: FolderOpen,
      items: [
        { title: 'Moje dokumenty', icon: FolderOpen, href: '/client/documents', area: 'documents' },
        { title: 'Wyciągi bankowe', icon: Landmark, href: '/invoices/bank', area: 'bank' },
        { title: 'Rachunki firmy', icon: Wallet, href: '/invoices/bank/accounts', area: 'bank' },
        { title: 'Podatki i ZUS', icon: Calculator, href: '/client/taxes', area: 'documents' },
        { title: 'Rejestry VAT i JPK', icon: FileSpreadsheet, href: '/invoices/vat', area: 'finance' },
      ],
    },
    {
      id: 'company',
      title: 'Firma',
      icon: Building2,
      items: [
        { title: 'Dostępy firmy', icon: Users, href: '/client/my-accountants', area: 'team' },
        { title: 'HR i Kadry', icon: Users2, href: '/hr', area: 'hr' },
        { title: 'Umowy pracowników', icon: FileText, href: '/hr/contracts', area: 'hr' },
        { title: 'Dokumenty kadrowe', icon: FolderOpen, href: '/hr/documents', area: 'hr' },
        { title: 'Moje polisy', icon: Shield, href: '/client/insurance', area: 'finance' },
        { title: 'Pojazdy', icon: Car, href: '/client/vehicles', area: 'documents' },
      ],
    },
  ]

  // Pokazujemy tylko to, do czego osoba ma dostęp w wybranej firmie; puste grupy znikają.
  // Dopóki dostęp się wczytuje, widać tylko pozycje bez obszaru.
  const companyAccess = useCompanyAccess(viewMode === 'client' ? activeCompany?.id : null)
  const canOpen = (item: ClientNavItem) =>
    item.siMsk
      ? !!companyAccess && canUseSiMsk(companyAccess.role, companyAccess.isSuperAdmin)
      : !item.area || (companyAccess?.view[item.area] ?? false)
  // Podgląd jako klient: menu jak u właściciela firmy. Sekcje, do których księgowa nie ma dostępu,
  // są widoczne, ale zablokowane (kłódka) – podgląd nie daje nowych uprawnień.
  const isLocked = (item: ClientNavItem) => clientPreview && !canOpen(item)
  const clientNavGroups = allClientNavGroups
    .map(group => ({
      ...group,
      items: group.items.filter(item => (clientPreview || canOpen(item)) && moduleVisible(item.href)),
    }))
    .filter(group => group.items.length > 0)
  const visibleTopItems = clientTopItems.filter(item => moduleVisible(item.href) && (clientPreview || canOpen(item)))
  const showLockedInfo = (item: ClientNavItem) =>
    toast.info(`Klient widzi tu sekcję „${item.title}”.`, {
      description: 'W podglądzie jej nie otworzysz, bo Twoja rola w tej firmie nie ma do niej dostępu.',
    })

  const clientNavItems = [...visibleTopItems, ...clientNavGroups.flatMap(group => group.items)].filter(item => !isLocked(item))

  const managementNavItems = [
    { 
      title: 'Użytk. i uprawnienia', 
      icon: Users, 
      href: '/users',
      badge: null,
      requiresAdmin: true,
    },
    { 
      title: 'Numery telefonów', 
      icon: Phone, 
      href: '/settings/phones',
      badge: null,
      requiresAdmin: true,
    },
    { 
      title: 'Firmy', 
      icon: Building2, 
      href: '/companies',
      badge: null,
      requiresAdmin: true,
    },
    { 
      title: 'Integracje', 
      icon: Plug, 
      href: '/integrations',
      badge: null,
      requiresAdmin: true,
    },
    { 
      title: 'Archiwum', 
      icon: Archive, 
      href: '/archive',
      badge: null,
    },
    { 
      title: 'Historia działań', 
      icon: History, 
      href: '/activity',
      badge: null,
    },
    { 
      title: 'Integracja WhatsApp', 
      icon: MessageSquare, 
      href: '/settings/whatsapp',
      badge: null,
      requiresAccountant: true,
    },
    { 
      title: 'Ustawienia firmy', 
      icon: Settings, 
      href: '/settings',
      badge: null,
      requiresAdmin: true,
    },
  ].filter(item => {
    if (item.requiresAdmin && !isAdmin) return false
    if (item.requiresAccountant && !isAccountant) return false
    return true
  })
  
  // Podświetlamy tylko jedną pozycję: najdłuższy adres pasujący do bieżącej strony
  const activeClientHref = clientNavItems
    .map(item => item.href)
    .filter(href => pathname === href || pathname.startsWith(href + '/'))
    .sort((a, b) => b.length - a.length)[0]
  const activeClientGroupId = clientNavGroups.find(group =>
    group.items.some(item => item.href === activeClientHref),
  )?.id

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
  }

  return (
    <Sidebar className="border-r-0 dashboard-sidebar">
      <SidebarHeader className="px-4 pt-5 pb-5">
        <Link href={viewMode === 'client' ? '/client' : '/'} className="flex items-center gap-3 group">
          <div className="relative h-11 w-11 shrink-0 rounded-2xl p-[2px] bg-[linear-gradient(140deg,oklch(0.82_0.11_85),oklch(0.70_0.14_166)_55%,oklch(0.45_0.12_262))] shadow-[0_8px_24px_-8px_oklch(0.70_0.14_166/0.55)] transition-transform duration-300 group-hover:scale-[1.04]">
            <div className="relative h-full w-full overflow-hidden rounded-[14px] bg-white">
              <Image
                src="/images/logo.png"
                alt="MiSKA – Moja Interaktywna Super Księgowa AI"
                fill
                className="object-cover"
              />
            </div>
          </div>
          <div className="flex flex-col sidebar-brand-text">
            <span className="text-[11px] font-semibold uppercase tracking-[0.18em] text-sidebar-foreground/55 leading-tight">
              Moja Interaktywna
            </span>
            <span className="text-[19px] font-bold leading-tight tracking-tight sidebar-brand-accent bg-[linear-gradient(90deg,oklch(0.86_0.13_166),oklch(0.80_0.12_150)_45%,oklch(0.86_0.10_85))] bg-clip-text text-transparent">
              Super Księgowa
            </span>
          </div>
        </Link>
        <CompanyLogoBadge companyId={activeCompany?.id} companyName={activeCompany?.name} />
      </SidebarHeader>
      
      <SidebarContent>
        {/* Przełącznik trybów: Superadmin / Księgowa / Użytkownik (tylko tryby, do których konto ma prawo) */}
        <SidebarGroup className="pb-0">
          <ModeSwitcher
            role={currentUser?.role}
            companyAccountant={currentUser?.company_accountant}
            current={clientPreview ? 'preview' : viewMode}
            onSelect={setViewMode}
            onPreview={() => setClientPreview(true)}
          />
        </SidebarGroup>
        {viewMode === 'accountant' && (
          <SidebarGroup>
            <SidebarGroupLabel className="px-3 text-[10.5px] font-semibold uppercase tracking-[0.16em] text-sidebar-foreground/45">
              Biuro rachunkowe
            </SidebarGroupLabel>
            <SidebarGroupContent>
              <SidebarMenu className="gap-1">
                {accountantTopItems.map((item) => (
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
                      <SidebarMenuItem>
                        <CollapsibleTrigger asChild>
                          <SidebarMenuButton
                            className="nav-item nav-group"
                            data-has-active={hasActive && !isOpen ? 'true' : undefined}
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
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
        )}

        {viewMode === 'client' && (
          <SidebarGroup>
            <SidebarGroupLabel className="px-3 text-[10.5px] font-semibold uppercase tracking-[0.16em] text-sidebar-foreground/45">
              Panel klienta
            </SidebarGroupLabel>
            <SidebarGroupContent>
              <SidebarMenu className="gap-1">
                {visibleTopItems.map((item) => isLocked(item) ? (
                  <SidebarMenuItem key={item.href}>
                    <SidebarMenuButton className="nav-item opacity-60" onClick={() => showLockedInfo(item)} title="Klient to widzi; w podglądzie zablokowane">
                      <item.icon className="h-4 w-4" />
                      <span className="flex-1 truncate">{item.title}</span>
                      <Lock className="h-3.5 w-3.5 shrink-0" />
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                ) : (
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
                ))}
                {clientNavGroups.map((group) => {
                  const isOpen = openClientGroups.includes(group.id)
                  const hasActive = group.id === activeClientGroupId
                  return (
                    <Collapsible
                      key={group.id}
                      asChild
                      open={isOpen}
                      onOpenChange={(open) => toggleClientGroup(group.id, open)}
                    >
                      <SidebarMenuItem>
                        <CollapsibleTrigger asChild>
                          <SidebarMenuButton
                            className="nav-item nav-group"
                            data-has-active={hasActive && !isOpen ? 'true' : undefined}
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
                            {group.items.map((item) => isLocked(item) ? (
                              <SidebarMenuSubItem key={item.href}>
                                <SidebarMenuSubButton asChild className="nav-subitem opacity-60">
                                  <button type="button" onClick={() => showLockedInfo(item)} title="Klient to widzi; w podglądzie zablokowane">
                                    <item.icon className="h-4 w-4" />
                                    <span className="flex-1 truncate text-left">{item.title}</span>
                                    <Lock className="h-3.5 w-3.5 shrink-0" />
                                  </button>
                                </SidebarMenuSubButton>
                              </SidebarMenuSubItem>
                            ) : (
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
        </div>
      </SidebarFooter>
    </Sidebar>
  )
}

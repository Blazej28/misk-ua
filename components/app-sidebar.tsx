'use client'

// AppSidebar v2 - with dynamic badges from data store
import Image from 'next/image'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import {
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
  Package,
  Shield,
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
  SidebarSeparator,
} from '@/components/ui/sidebar'
import { useApp } from '@/lib/context'
import { useDataStore } from '@/lib/store'
import { Avatar, AvatarFallback } from '@/components/ui/avatar'
import { Badge } from '@/components/ui/badge'
import { CompanySwitcher } from '@/components/company-switcher'
import { ThemeVariantSwitcher } from '@/components/theme-variant-switcher'

export function AppSidebar() {
  const pathname = usePathname()
  const { currentUser, viewMode, activeCompany, activeRole, userCompanies } = useApp()
  const { approvals, whatsappMessages, documents } = useDataStore()
  
  // Calculate dynamic badges
  const pendingApprovals = approvals.filter(a => a.status === 'pending').length
  const unreadWhatsApp = whatsappMessages.filter(m => !m.is_read && m.ai_processed).length
  const missingDocs = documents.filter(d => d.status === 'missing' && d.company_id === activeCompany?.id).length
  
  const getInitials = (name: string) => {
    return name.split(' ').map(n => n[0]).join('').toUpperCase()
  }
  
  // Check if user has accountant role
  const isAccountant = activeRole === 'accountant' || activeRole === 'accountant_admin' || activeRole === 'super_admin'
  // Check if user has admin rights (can manage users and settings)
  const isAdmin = activeRole === 'owner' || activeRole === 'super_admin' || activeRole === 'accountant_admin' || activeRole === 'company_owner' || activeRole === 'company_admin'
  
  // Dynamiczna nazwa menu w zależności od liczby firm
  const hasOneCompany = userCompanies.length === 1
  const companiesMenuTitle = hasOneCompany ? 'Moja firma' : 'Moje firmy'
  
  const accountantNavItems = [
    { 
      title: 'Panel księgowej', 
      icon: LayoutDashboard, 
      href: '/',
      badge: null,
    },
    { 
      title: 'Mój link', 
      icon: Link2, 
      href: '/my-link',
      badge: null,
    },
    { 
      title: 'Do zatwierdzenia', 
      icon: CheckSquare, 
      href: '/approvals',
      badge: pendingApprovals > 0 ? pendingApprovals : null,
    },
    { 
      title: 'Zobowiązania podatkowe', 
      icon: Calculator, 
      href: '/tax-obligations',
      badge: null,
    },
    { 
      title: 'Wszystkie dokumenty', 
      icon: FolderOpen, 
      href: '/all-documents',
      badge: null,
    },
    { 
      title: 'WhatsApp', 
      icon: MessageSquare, 
      href: '/whatsapp',
      badge: unreadWhatsApp > 0 ? unreadWhatsApp : null,
    },
    { 
      title: 'Centrum AI', 
      icon: Bot, 
      href: '/ai-center',
      badge: null,
    },
  ]

  const clientNavItems = [
    { 
      title: 'Panel klienta', 
      icon: LayoutDashboard, 
      href: '/client',
      badge: null,
    },
    { 
      title: companiesMenuTitle, 
      icon: Building2, 
      href: '/client/my-companies',
      badge: null,
    },
    { 
      title: 'Powiadomienia', 
      icon: Bell, 
      href: '/client/notifications',
      badge: null,
    },
    { 
      title: 'Moje dokumenty', 
      icon: FolderOpen, 
      href: '/client/documents',
      badge: null,
    },
    { 
      title: 'Moje faktury', 
      icon: FileText, 
      href: '/client/invoices',
      badge: null,
    },
    { 
      title: 'Rozliczenia', 
      icon: CalendarDays, 
      href: '/client/settlements',
      badge: null,
    },
    { 
      title: 'Moje polisy', 
      icon: Shield, 
      href: '/client/insurance',
      badge: null,
    },
    { 
      title: 'Dostępy firmy', 
      icon: Users, 
      href: '/client/my-accountants',
      badge: null,
    },
    { 
      title: 'Integracje', 
      icon: Plug, 
      href: '/integrations',
      badge: null,
    },
  ]

  const companyNavItems = [
    { 
      title: 'Rozliczenie miesiąca', 
      icon: CalendarDays, 
      href: '/monthly-settlement',
      badge: null,
    },
    { 
      title: 'Faktury', 
      icon: FileText, 
      href: '/invoices',
      badge: null,
    },
    { 
      title: 'Kontrahenci', 
      icon: Users, 
      href: '/invoices/contractors',
      badge: null,
    },
    { 
      title: 'Produkty i usługi', 
      icon: Receipt, 
      href: '/invoices/products',
      badge: null,
    },
    { 
      title: 'Magazyn', 
      icon: Package, 
      href: '/invoices/warehouse',
      badge: null,
    },
    { 
      title: 'Dokumenty', 
      icon: FolderOpen, 
      href: '/documents',
      badge: null,
    },
    { 
      title: 'Lista braków', 
      icon: ClipboardList, 
      href: '/missing',
      badge: missingDocs > 0 ? missingDocs : null,
    },
    { 
      title: 'Podatki i płatności', 
      icon: Receipt, 
      href: '/taxes',
      badge: null,
    },
    { 
      title: 'Polisy ubezpieczeniowe', 
      icon: Shield, 
      href: '/insurance',
      badge: null,
    },
  ]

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
  
  return (
    <Sidebar className="border-r-0 dashboard-sidebar">
      <SidebarHeader className="p-4 pb-6">
        <Link href={viewMode === 'client' ? '/client' : '/'} className="flex items-center gap-3 group">
          <div className="relative h-11 w-11 overflow-hidden rounded-xl ring-2 ring-white/10 group-hover:ring-white/20 transition-all">
            <Image
              src="/images/logo.png"
              alt="Twoja Super Księgowa"
              fill
              className="object-cover"
            />
          </div>
          <div className="flex flex-col sidebar-brand-text">
            <span className="text-sm font-medium text-sidebar-foreground/70 leading-tight">
              Twoja Super
            </span>
            <span className="text-lg font-bold leading-tight sidebar-brand-accent text-emerald-400">
              Księgowa
            </span>
          </div>
        </Link>
      </SidebarHeader>
      
      <SidebarContent>
        {viewMode === 'accountant' && (
          <SidebarGroup>
            <SidebarGroupLabel className="text-sidebar-foreground/60">
              Księgowość
            </SidebarGroupLabel>
            <SidebarGroupContent>
              <SidebarMenu>
                {accountantNavItems.map((item) => (
                  <SidebarMenuItem key={item.href}>
                    <SidebarMenuButton 
                      asChild 
                      isActive={pathname === item.href}
                      className="justify-between"
                    >
                      <Link href={item.href}>
                        <span className="flex items-center gap-3">
                          <item.icon className="h-4 w-4" />
                          {item.title}
                        </span>
                        {item.badge && (
                          <Badge variant="secondary" className="bg-sidebar-primary text-sidebar-primary-foreground text-xs px-1.5 py-0.5 min-w-[20px] justify-center">
                            {item.badge}
                          </Badge>
                        )}
                      </Link>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                ))}
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
        )}
        
        {viewMode === 'client' && (
          <SidebarGroup>
            <SidebarGroupLabel className="text-sidebar-foreground/60">
              Panel klienta
            </SidebarGroupLabel>
            <SidebarGroupContent>
              <SidebarMenu>
                {clientNavItems.map((item) => (
                  <SidebarMenuItem key={item.href}>
                    <SidebarMenuButton 
                      asChild 
                      isActive={pathname === item.href || pathname.startsWith(item.href + '/')}
                    >
                      <Link href={item.href}>
                        <item.icon className="h-4 w-4" />
                        {item.title}
                      </Link>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                ))}
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
        )}
        
        {viewMode === 'accountant' && (
          <>
            <SidebarSeparator />
            
            <SidebarGroup>
              <div className="px-2 py-2">
                <CompanySwitcher />
              </div>
              <SidebarGroupContent>
                <SidebarMenu>
                  {companyNavItems.map((item) => (
                    <SidebarMenuItem key={item.href}>
                      <SidebarMenuButton 
                        asChild 
                        isActive={pathname === item.href}
                        className="justify-between"
                      >
                        <Link href={item.href}>
                          <span className="flex items-center gap-3">
                            <item.icon className="h-4 w-4" />
                            {item.title}
                          </span>
                          {item.badge && (
                            <Badge variant="secondary" className="bg-orange-500 text-white text-xs px-1.5 py-0.5 min-w-[20px] justify-center">
                              {item.badge}
                            </Badge>
                          )}
                        </Link>
                      </SidebarMenuButton>
                    </SidebarMenuItem>
                  ))}
                </SidebarMenu>
              </SidebarGroupContent>
            </SidebarGroup>
            
            <SidebarSeparator />
            
            <SidebarGroup>
              <SidebarGroupLabel className="text-sidebar-foreground/60">
                Zarządzanie
              </SidebarGroupLabel>
              <SidebarGroupContent>
                <SidebarMenu>
                  {managementNavItems.map((item) => (
                    <SidebarMenuItem key={item.href}>
                      <SidebarMenuButton 
                        asChild 
                        isActive={pathname === item.href}
                      >
                        <Link href={item.href}>
                          <item.icon className="h-4 w-4" />
                          {item.title}
                        </Link>
                      </SidebarMenuButton>
                    </SidebarMenuItem>
                  ))}
                </SidebarMenu>
              </SidebarGroupContent>
            </SidebarGroup>
          </>
        )}
      </SidebarContent>
      
      <SidebarFooter className="p-4">
        <SidebarSeparator className="mb-4" />
        <div className="flex items-center gap-3">
          <Avatar className="h-9 w-9 bg-sidebar-accent">
            <AvatarFallback className="bg-sidebar-primary text-sidebar-primary-foreground text-sm">
              {getInitials(currentUser.name)}
            </AvatarFallback>
          </Avatar>
          <div className="flex flex-col flex-1 min-w-0">
            <span className="text-sm font-medium text-sidebar-foreground truncate">
              {currentUser.name}
            </span>
            <span className="text-xs text-sidebar-foreground/60 truncate">
              {currentUser.email}
            </span>
          </div>
        </div>
        <SidebarMenu className="mt-3">
          <SidebarMenuItem>
            <SidebarMenuButton asChild size="sm">
              <Link href="/help" className="text-sidebar-foreground/70">
                <HelpCircle className="h-4 w-4" />
                Pomoc
              </Link>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
        
        {/* Theme Variant Switcher */}
        <div className="mt-3 pt-3 border-t border-sidebar-border">
          <ThemeVariantSwitcher compact />
        </div>
      </SidebarFooter>
    </Sidebar>
  )
}

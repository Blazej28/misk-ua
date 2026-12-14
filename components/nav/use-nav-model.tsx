'use client'

// Wspólny model menu: to samo menu boczne (komputer) i dolny pasek + ekran „Więcej” (telefon).
import Image from 'next/image'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { Suspense, useEffect, useState } from 'react'
import { AtSign, BookCopy, ClipboardPen, CalendarClock, FileCheck2, Scale, FileBarChart, BookOpen, Building, Car, FileSignature, Gavel, FileStack, FolderKanban, HardHat,
  BarChart3,
  LayoutDashboard,
  LayoutGrid,
  Timer,
  Send,
  FileText,
  FolderOpen,
  Globe,
  UserX,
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
  PackageCheck,
  Warehouse,
  ListChecks,
  ChevronRight,
  Mail,
  Sparkles,
  type LucideIcon,
  ClipboardCheck,
  FileMinus2,
  Plane,
  Truck,
  CircleDot,
  ShieldCheck,
  Gift,
  Orbit,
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
import { T as TIRES_T } from '@/lib/przechowalnia/texts'
import { T as BOOKINGS_T } from '@/lib/bookings/texts'
import { refreshUnreadMessages, useUnreadMessages } from '@/lib/messages/unread-store'
import { ModeSwitcher } from '@/components/mode-switcher'
import { isPersonalPath } from '@/components/personal/account-type-switcher'
import { PersonalNav } from '@/components/personal/personal-nav'
import { CompanyLogoBadge } from '@/components/company/company-logo-badge'
import { moduleGranted, moduleOn, useCompanyAccess } from '@/lib/use-company-access'
import { moduleForPath } from '@/lib/modules'
import { isCompanyAccountantRole, isOwnerToolPath } from '@/lib/auth/accountant-hidden'
import { DemoWishlistNav } from '@/components/demo/demo-wishlist-nav'
import { accountingScope, scopeForPath } from '@/lib/tax-forms'
import { isTeamAdminRole, type ViewArea } from '@/lib/team'
import { canUseSiMsk } from '@/lib/si-msk/scope'
import { Avatar, AvatarFallback } from '@/components/ui/avatar'
import { Badge } from '@/components/ui/badge'
import { buildPanelV2 } from '@/components/nav/panel-v2'
import { usePanelVersion } from '@/components/nav/use-panel-version'
import { isPlOnlyPath } from '@/lib/country/ua/pl-only'
import { ET as EQUIPMENT_T } from '@/lib/equipment/texts'


export function useNavModel() {
  const pathname = usePathname() || ''
  const { currentUser, viewMode, activeCompany, activeRole } = useApp()
  const { currentUser: authUser } = useAuth()
  // Nieprzeczytane wiadomości + dokumenty do mojego podpisu w wybranej firmie (wspólny licznik z nagłówkiem)
  const messageCounts = useUnreadMessages(activeCompany?.id)
  useEffect(() => {
    refreshUnreadMessages()
  }, [pathname])
  const messageBadge = messageCounts && messageCounts.unread + messageCounts.to_sign > 0 ? messageCounts.unread + messageCounts.to_sign : null

  const getInitials = (name: string) => {
    return name.split(' ').map(n => n[0]).join('').toUpperCase()
  }
  
  // Moduły i dostęp w wybranej firmie (także podgląd superadmina „jako użytkownik”)
  const moduleAccess = useCompanyAccess(activeCompany?.id)
  const preview = moduleAccess?.preview ?? null
  // Superadmin widzi w każdej firmie wszystko, co Właściciel, także tam, gdzie ma słabszą własną rolę.
  // W trybie „Podgląd jako” menu liczy się z roli oglądanej osoby.
  const isSuperAdmin = authUser?.role === 'super_admin'
  // Check if user has accountant role
  const isAccountant = preview
    ? preview.role === 'accountant'
    : isSuperAdmin || activeRole === 'accountant' || activeRole === 'accountant_admin' || activeRole === 'super_admin'
  // Check if user has admin rights (can manage users and settings)
  const isAdmin = preview
    ? isTeamAdminRole(preview.role)
    : isSuperAdmin || String(activeRole) === 'owner' || activeRole === 'super_admin' || activeRole === 'accountant_admin' || activeRole === 'company_owner' || activeRole === 'company_admin'
  
  // Zakres księgowości wg formy prawnej i opodatkowania wybranej firmy (JDG nie widzi planu kont i CIT, sp. z o.o. – KPiR)
  // Działy, które nie dotyczą firmy, w ogóle nie pokazują się w menu; można je włączyć ręcznie
  // w Ustawieniach programu → „Księgowość wg formy firmy” (moduleAccess.scopeOn).
  const scope = accountingScope(activeCompany, moduleAccess?.scopeOn)
  const kpirTitle = !scope.known ? 'KPiR i ewidencja ryczałtu' : scope.ryczalt ? 'Ewidencja przychodów (ryczałt)' : 'KPiR'
  const scopeVisible = (href: string) => {
    const need = scopeForPath(href.split('?')[0])
    return !need || scope[need]
  }

  // Menu księgowej: najczęstsze pozycje na górze, reszta w rozwijanych grupach (jak u klienta)
  type AccountantNavItem = { title: string; icon: LucideIcon; href: string; badge?: number | null }
  const accountantTopItems: AccountantNavItem[] = [
    { title: 'Panel księgowej', icon: LayoutDashboard, href: '/' },
    { title: 'Moi klienci', icon: Building2, href: '/companies' },
    { title: 'Tablica statusów', icon: LayoutGrid, href: '/companies/statusy' },
    { title: 'ZUS klientów', icon: Shield, href: '/companies/zus' },
    { title: 'Czas pracy i rentowność', icon: Timer, href: '/companies/czas-pracy' },
    { title: 'Kalendarz terminów', icon: CalendarClock, href: '/kalendarz' },
    { title: 'Fakturowanie biura', icon: Receipt, href: '/biuro/faktury' },
    // AML (фінмоніторинг) бюро: картки клієнтів, готівкові операції, реєстр повідомлень, правила і навчання – /biuro/aml
    { title: 'AML (pranie pieniędzy)', icon: ShieldCheck, href: '/biuro/aml' },
    { title: 'Rozliczenie miesiąca', icon: Calculator, href: '/rozliczenie' },
    { title: 'Faktury z KSeF', icon: FileDown, href: '/ksef' },
    { title: 'Wiadomości', icon: Mail, href: '/messages', badge: messageBadge },
    // Poczta: własne firmowe skrzynki e-mail osoby (IMAP/SMTP, Microsoft 365)
    { title: 'Poczta', icon: AtSign, href: '/poczta' },
    // Analiza plików Excel/CSV poleceniem do MiSKI (porównaj, zsumuj, podziel, PDF)
    { title: 'Analiza plików Excel', icon: FileSpreadsheet, href: '/analiza-plikow' },
  ].filter(item => !isPlOnlyPath(item.href))
  const allAccountantNavGroups: { id: string; title: string; icon: LucideIcon; items: AccountantNavItem[] }[] = [
    {
      id: 'acc-docs',
      title: 'Dokumenty',
      icon: FolderOpen,
      items: [
        { title: 'Dokumenty firmy', icon: FolderOpen, href: '/client/documents' },
        { title: 'Umowy firmy', icon: FileSignature, href: '/client/contracts' },
        { title: 'Wszystkie dokumenty', icon: Archive, href: '/all-documents' },
        { title: 'Do zatwierdzenia', icon: CheckSquare, href: '/approvals' },
        { title: 'Checklisty JDG', icon: ClipboardList, href: '/checklists' },
        { title: 'Protokoły przekazania dokumentów', icon: ClipboardList, href: '/companies/protokoly-przekazania' },
      ],
    },
    {
      id: 'acc-fin',
      title: 'Faktury i podatki',
      icon: FileText,
      items: [
        { title: 'Faktury', icon: FileText, href: '/invoices' },
        { title: 'Projekty', icon: FolderKanban, href: '/invoices/projects' },
        { title: 'Pracownicy na budowach', icon: HardHat, href: '/invoices/projects/pracownicy' },
        { title: 'Wyciągi bankowe', icon: Landmark, href: '/invoices/bank' },
        { title: 'Rejestry VAT i JPK', icon: FileSpreadsheet, href: '/invoices/vat' },
        { title: 'VAT-UE, VAT-27, złe długi', icon: FileCheck2, href: '/invoices/vat/informacje' },
        { title: 'Zobowiązania podatkowe', icon: Receipt, href: '/tax-obligations' },
        { title: 'Składki i podatki klientów', icon: Send, href: '/tax-obligations/klienci' },
      ],
    },
    {
      id: 'acc-books',
      title: 'Księgowość',
      icon: BookOpen,
      items: [
        { title: kpirTitle, icon: BookOpen, href: '/ksiegi' },
        { title: 'Środki trwałe i wyposażenie', icon: Building, href: '/ksiegi/srodki-trwale' },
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
        { title: 'WhatsApp', icon: MessageSquare, href: '/whatsapp' },
        { title: 'Centrum AI', icon: Bot, href: '/ai-center' },
        { title: 'MiSKA', icon: Sparkles, href: '/si-msk' },
        { title: 'Program polecający', icon: Gift, href: '/program-polecajacy' },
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
        { title: 'Табелі годин (бригадири)', icon: ClipboardCheck, href: '/hr/listy-godzin' },
        { title: 'Nieobecności', icon: CalendarDays, href: '/hr/absences' },
        { title: 'Urlopy', icon: CalendarDays, href: '/hr/urlopy' },
        { title: 'Відрядження', icon: Plane, href: '/hr/delegacje' },
        { title: 'Delegowanie za granicę (A1)', icon: Plane, href: '/hr/delegowanie' },
        { title: 'Zaświadczenia o zatrudnieniu', icon: FileText, href: '/hr/zaswiadczenia' },
        { title: 'Stanowiska i jawność płac', icon: Scale, href: '/hr/stanowiska' },
        { title: 'Autozapis do PPK 2027', icon: Repeat, href: '/hr/ppk-autozapis' },
        { title: 'Płace', icon: Receipt, href: '/hr/payroll' },
        { title: 'Deklaracje PIT-11, PIT-4R', icon: FileStack, href: '/hr/deklaracje' },
        { title: 'Dokumenty kadrowe', icon: FolderOpen, href: '/hr/documents' },
        { title: 'Dokumentacja BHP i badania', icon: ShieldCheck, href: '/hr/dokumentacja' },
        { title: 'Legalizacja pobytu', icon: Globe, href: '/hr/legalizacja' },
        { title: 'Звірка виплат', icon: Scale, href: '/hr/rozliczenie-wyplat' },
        { title: 'Te same osoby: Kadry i faktury', icon: UserX, href: '/hr/te-same-osoby' },
      ],
    },
  ]
  // Moduły dodatkowe wyłączone w wybranej firmie znikają z menu (Ustawienia programu → Moduły)
  // Moduły użytkowe właściciela (Oferty, Cennik, Pracownicy na budowach, protokolanci, opony) znikają
  // w Panelu księgowej (u każdego) i u osoby, która w tej firmie jest Księgową (także w panelu klienta)
  const ownerToolsHidden = viewMode === 'accountant' || (!!moduleAccess && !moduleAccess.isSuperAdmin && isCompanyAccountantRole(moduleAccess.role))
  // Kadry i płace (/hr/…) w Panelu księgowej tylko dla osoby z uprawnieniem „Kadry i płace” w tej firmie
  // (księgowa bez profilu kadrowego nie widzi m.in. Stanowisk i jawności płac; serwer i tak wymaga 'hr')
  const hrHidden = (href: string) => viewMode === 'accountant' && /^\/hr(\/|$|\?)/.test(href) && !!moduleAccess && !moduleAccess.view.hr
  const moduleVisible = (href: string) => {
    if (ownerToolsHidden && isOwnerToolPath(href)) return false
    if (hrHidden(href)) return false
    // MiSK Україна: ekrany tylko-PL (KSeF, ZUS, JPK, PIT…) są wyłączone
    if (isPlOnlyPath(href)) return false
    const m = moduleForPath(href)
    if (m === 'site_workers' && !(moduleAccess?.view.site_workers ?? false)) return false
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

  // Panel księgowej 2.0 (beta): 5 głównych zakładek w firmie; te same filtry modułów i formy firmy co w 1.0
  const [panelVersion, setPanelVersion] = usePanelVersion()
  const panelV2 = viewMode === 'accountant' && panelVersion === '2'
  const v2Visible = <T extends { href: string }>(items: T[]) =>
    items.filter(item => {
      const path = item.href.split('?')[0]
      return !isPlOnlyPath(item.href) && moduleVisible(path) && scopeVisible(path)
    })
  const v2Raw = buildPanelV2(scope, messageBadge)
  const v2 = {
    office: v2Visible(v2Raw.office),
    main: v2Raw.main.map(s => ({ ...s, items: v2Visible(s.items) })).filter(s => s.items.length > 0),
    more: v2Raw.more.map(s => ({ ...s, items: v2Visible(s.items) })).filter(s => s.items.length > 0),
  }

  // Menu klienta: kilka stałych pozycji na górze, reszta w rozwijanych grupach
  // area: obszar, do którego trzeba mieć dostęp (brak = widzi każdy członek firmy)
  type ClientNavItem = { title: string; icon: LucideIcon; href: string; area?: ViewArea; badge?: number | null; siMsk?: boolean; investor?: boolean; also?: string[] }
  type ClientNavGroup = { id: string; title: string; icon: LucideIcon; items: ClientNavItem[] }

  const clientTopItems: ClientNavItem[] = [
    { title: 'Panel klienta', icon: LayoutDashboard, href: '/client', area: 'accounting' },
    { title: 'Zestawienia', icon: BarChart3, href: '/client/reports', area: 'reports' },
    // Wiadomości z plikami (np. do podpisu): dla każdej roli w firmie
    { title: 'Wiadomości', icon: Mail, href: '/messages', badge: messageBadge },
    // Poczta: własne firmowe skrzynki e-mail osoby (IMAP/SMTP, Microsoft 365)
    { title: 'Poczta', icon: AtSign, href: '/poczta' },
    // Historia rozmów WhatsApp z MiSKA: każdy członek firmy widzi rozmowy swojej firmy (serwer sprawdza dostęp)
    { title: 'WhatsApp', icon: MessageSquare, href: '/whatsapp' },
    // MiSKA: Właściciel, Administrator i Księgowa (serwer sprawdza to samo)
    { title: 'MiSKA', icon: Sparkles, href: '/si-msk', siMsk: true },
    // Analiza plików Excel/CSV poleceniem do MiSKI: każdy członek firmy (plik zostaje w przeglądarce)
    { title: 'Analiza plików Excel', icon: FileSpreadsheet, href: '/analiza-plikow' },
    // Program polecający: zawsze na wierzchu pod MiSKĄ, dla każdej osoby (każdy widzi tylko swoje polecenia);
    // chowa go wyłączenie modułu „Program polecający” w Ustawieniach programu → Moduły
    { title: 'Program polecający', icon: Gift, href: '/program-polecajacy' },
    // Osoba, która jest też protokolantem innej firmy: wejście do jej panelu protokołów
    ...(authUser?.protocol_writer ? [{ title: 'Moje protokoły (protokolant)', icon: ClipboardCheck, href: '/protokolant' }] : []),
  ]

  const allClientNavGroups: ClientNavGroup[] = [
    {
      id: 'invoices',
      title: 'Faktury i sprzedaż',
      icon: FileText,
      items: [
        // Noty obciążeniowe i uznaniowe: przycisk „Noty” na liście sprzedaży (bez osobnej pozycji w menu)
        { title: 'Faktury', icon: FileText, href: '/invoices', area: 'invoices', also: ['/invoices/noty'] },
        { title: 'Faktury cykliczne', icon: Repeat, href: '/invoices/recurring', area: 'invoices' },
        { title: 'Projekty', icon: FolderKanban, href: '/invoices/projects', area: 'invoices' },
        { title: 'Pracownicy na budowach', icon: HardHat, href: '/invoices/projects/pracownicy', area: 'site_workers' },
        { title: 'Oferty', icon: FileSignature, href: '/invoices/offers', area: 'invoices' },
        // WZ – wydanie zewnętrzne (zakładka listy ofert); z kilku WZ jedna faktura
        { title: 'Видаткові накладні', icon: Truck, href: '/invoices/wz', area: 'invoices' },
        // Przechowalnia opon (moduł włączany na życzenie): klienci, komplety, magazyn, rozliczenia, kalendarz wymian
        { title: TIRES_T.module, icon: CircleDot, href: '/przechowalnia', area: 'invoices' },
        // Wizyty i rezerwacje (moduł włączany na życzenie)
        { title: BOOKINGS_T.module, icon: CalendarClock, href: '/wizyty', area: 'invoices' },
        // Przetargi publiczne (e-Zamówienia, TED) – wspólna lista pobierana codziennie rano
        { title: 'Przetargi', icon: Gavel, href: '/invoices/offers/przetargi', area: 'invoices' },
        // Protokoły odbioru auta (myjnia, oklejanie): w menu dla firm z autami klientów; pozostałe wchodzą z listy ofert
        ...(activeCompany?.demo_kind === 'auto'
          ? [{ title: 'Protokoły odbioru', icon: ClipboardCheck, href: '/invoices/offers/protokoly', area: 'invoices' as ViewArea }]
          : []),
        // Protokoły odbioru robót od protokolantów (zatwierdzanie i faktura z protokołu)
        { title: 'Protokoły odbioru robót', icon: ClipboardList, href: '/invoices/protokoly-robot', area: 'invoices' },
        // Odwrotnie: zleceniodawca prosi podwykonawcę o prawo sporządzania jego protokołów (link do przyjęcia)
        { title: 'Zostań protokolantem firmy', icon: ClipboardPen, href: '/invoices/zostan-protokolantem', area: 'invoices' },
        { title: 'Cennik usług i produktów', icon: ListChecks, href: '/invoices/price-list', area: 'invoices' },
      ],
    },
    {
      id: 'documents',
      title: 'Dokumenty i księgowość',
      icon: FolderOpen,
      items: [
        // Umowy firmy (/client/contracts) to zakładka „Umowy” u góry Moich dokumentów – bez osobnej pozycji w menu
        { title: 'Moje dokumenty', icon: FolderOpen, href: '/client/documents', area: 'documents', also: ['/client/contracts', '/client/licenses', '/client/kontrole'] },
        // WZ od dostawców: każdy członek firmy (pracownik widzi tylko swoje); moduł Projekty
        { title: 'Накладні від постачальників', icon: PackageCheck, href: '/invoices/wz-od-dostawcow' },
        // Rachunki firmy z zakładką „Wyciągi bankowe” (/invoices/bank) u góry strony – bez osobnej pozycji w menu
        { title: 'Rachunki firmy', icon: Wallet, href: '/invoices/bank/accounts', area: 'bank', also: ['/invoices/bank', '/invoices/bank/kasa', '/invoices/bank/pozyczki'] },
        { title: 'Podatki i ZUS', icon: Calculator, href: '/client/taxes', area: 'documents' },
        { title: 'Środki trwałe i wyposażenie', icon: Building, href: '/ksiegi/srodki-trwale', area: 'finance' },
        { title: 'Rejestry VAT i JPK', icon: FileSpreadsheet, href: '/invoices/vat', area: 'finance' },
      ],
    },
    {
      id: 'hr',
      title: 'Kadry i płace',
      icon: Users2,
      items: [
        { title: 'HR i Kadry', icon: Users2, href: '/hr', area: 'hr' },
        { title: 'Umowy pracowników', icon: FileText, href: '/hr/contracts', area: 'hr' },
        { title: 'Listy obecności i rachunki', icon: ClipboardList, href: '/hr/attendance', area: 'hr' },
        { title: 'Czas pracy', icon: CalendarClock, href: '/hr/timesheets', area: 'hr' },
        // Listy godzin od brygadzistów: Kadry i brygadziści grup (także z rolą Pracownik)
        { title: 'Табелі годин (бригадири)', icon: ClipboardCheck, href: '/hr/listy-godzin', area: 'timesheets' },
        { title: 'Dokumenty kadrowe', icon: FolderOpen, href: '/hr/documents', area: 'hr' },
        { title: 'Dokumentacja BHP i badania', icon: ShieldCheck, href: '/hr/dokumentacja', area: 'hr' },
        { title: 'Legalizacja pobytu', icon: Globe, href: '/hr/legalizacja', area: 'hr' },
        { title: 'Delegowanie za granicę (A1)', icon: Plane, href: '/hr/delegowanie', area: 'hr' },
        { title: 'Звірка виплат', icon: Scale, href: '/hr/rozliczenie-wyplat', area: 'hr' },
        { title: 'Te same osoby: Kadry i faktury', icon: UserX, href: '/hr/te-same-osoby', area: 'hr' },
      ],
    },
    {
      id: 'company',
      title: 'Firma',
      icon: Building2,
      items: [
        // Dostępy firmy: każda osoba (Właściciel i Administrator zarządzają, pozostali widzą „Moje dostępy”)
        { title: 'Dostępy firmy', icon: Users, href: '/client/my-accountants' },
        { title: 'Moje polisy', icon: Shield, href: '/client/insurance', area: 'fleet' },
        { title: 'Pojazdy', icon: Car, href: '/client/vehicles', area: 'fleet' },
        { title: 'Leasingi', icon: FileSignature, href: '/client/leases', area: 'fleet' },
        // Огляди обладнання: ОТК, устаткування підвищеної небезпеки, тахографи, сервіс авто, машин і інструменту
        { title: EQUIPMENT_T.menu, icon: HardHat, href: '/client/badania-sprzetu', area: 'fleet' },
        // Magazyn w „Firma” (decyzja 10.12.2026); uprawnienie jak dotąd z obszaru Faktury
        { title: 'Magazyn', icon: Warehouse, href: '/invoices/warehouse', area: 'invoices' },
      ],
    },
  ]

  // Pokazujemy tylko to, do czego osoba ma dostęp w wybranej firmie; puste grupy znikają.
  // Dopóki dostęp się wczytuje, widać tylko pozycje bez obszaru.
  const companyAccess = useCompanyAccess(viewMode === 'client' ? activeCompany?.id : null)
  // Pracownik (widzi tylko to, co sam dodał): w menu wyłącznie „Moje dokumenty” i „WZ od dostawców”
  const ownOnlyHidden = (href: string) => !!companyAccess?.ownOnly && href !== '/client/documents' && href !== '/invoices/wz-od-dostawcow' && href !== '/program-polecajacy' && href !== '/poczta' && href !== '/client/my-accountants'
  const clientNavGroups = allClientNavGroups
    .map(group => ({
      ...group,
      items: group.items.filter(item => (!item.area || (companyAccess?.view[item.area] ?? false) || moduleGranted(companyAccess, moduleForPath(item.href))) && moduleVisible(item.href) && scopeVisible(item.href) && !ownOnlyHidden(item.href)),
    }))
    .filter(group => group.items.length > 0)
  const visibleTopItems = clientTopItems.filter(item =>
    !moduleVisible(item.href) || ownOnlyHidden(item.href)
      ? false
      : item.siMsk
      ? !!companyAccess && canUseSiMsk(companyAccess.role, companyAccess.isSuperAdmin)
      : item.investor
      ? !!authUser?.investor || (!!companyAccess && (companyAccess.isSuperAdmin || companyAccess.role === 'company_owner'))
      : !item.area || (companyAccess?.view[item.area] ?? false),
  )

  const clientNavItems = [...visibleTopItems, ...clientNavGroups.flatMap(group => group.items)]

  // Kolejność menu bocznego klienta: praca na górze, komunikacja na dole.
  // Pojedyncze pozycje (href) i grupy (group:id) przeplatają się; czego nie ma na liście, trafia na koniec.
  const clientSidebarOrder = [
    '/client', 'group:invoices', 'group:documents', '/client/reports', 'group:hr', 'group:company',
    '/messages', '/poczta', '/whatsapp', '/si-msk', '/program-polecajacy',
  ]
  type ClientSidebarEntry = { kind: 'item'; key: string; item: ClientNavItem } | { kind: 'group'; key: string; group: ClientNavGroup }
  const clientSidebarEntries: ClientSidebarEntry[] = [
    ...visibleTopItems.map(item => ({ kind: 'item' as const, key: item.href, item })),
    ...clientNavGroups.map(group => ({ kind: 'group' as const, key: `group:${group.id}`, group })),
  ]
  const orderRank = (key: string) => {
    const i = clientSidebarOrder.indexOf(key)
    return i === -1 ? clientSidebarOrder.length : i
  }
  clientSidebarEntries.sort((a, b) => orderRank(a.key) - orderRank(b.key))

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
  // (`also` – ekrany bez własnej pozycji, np. Wyciągi bankowe w Rachunkach firmy, Umowy w Moich dokumentach)
  const activeClientHref = clientNavItems
    .flatMap(item => [item.href, ...(item.also ?? [])].map(path => ({ path, href: item.href })))
    .filter(({ path }) => pathname === path || pathname.startsWith(path + '/'))
    .sort((a, b) => b.path.length - a.path.length)[0]?.href
  const activeClientGroupId = clientNavGroups.find(group =>
    group.items.some(item => item.href === activeClientHref),
  )?.id

  // Pozycje schowane, bo moduł jest wyłączony w Ustawieniach programu (ekran „Więcej” pokazuje je osobno)
  const hiddenModuleItems = (viewMode === 'accountant'
    ? [...accountantTopItems, ...allAccountantNavGroups.flatMap(g => g.items)]
    : [...clientTopItems, ...allClientNavGroups.flatMap(g => g.items)]
  ).filter((item, i, arr) => !isPlOnlyPath(item.href) && !moduleVisible(item.href) && !(ownerToolsHidden && isOwnerToolPath(item.href)) && !hrHidden(item.href) && arr.findIndex(x => x.href === item.href) === i)

  return {
    pathname, viewMode, activeCompany, getInitials, isAccountant, isAdmin, messageBadge,
    accountantTopItems, accountantNavGroups, activeAccountantHref, activeAccountantGroupId,
    visibleTopItems, clientNavGroups, clientNavItems, clientSidebarEntries, activeClientHref, activeClientGroupId,
    managementNavItems, hiddenModuleItems, scope,
    panelVersion, setPanelVersion, panelV2, v2,
  }
}

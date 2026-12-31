'use client'

import { isPlOnlyPath } from '@/lib/country/ua/pl-only'

// Wspólny model menu: to samo menu boczne (komputer) i dolny pasek + ekran „Więcej” (telefon).
import { canSeePayrollLists } from '@/lib/hr-split'
import { isOfficeAdminRole } from '@/lib/office/team-core'
import { SETTINGS_V2 } from '@/components/nav/settings-version'
import Image from 'next/image'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { Suspense, useEffect, useState } from 'react'
import {
  AtSign,
  Bomb,
  BookCopy,
  ClipboardPen,
  CalendarCheck,
  CalendarClock,
  FileCheck2,
  Scale,
  FileBarChart,
  BookOpen,
  Building,
  Car,
  FileSignature,
  Gavel,
  FileStack,
  FolderKanban,
  HardHat,
  BarChart3,
  LayoutDashboard,
  LayoutGrid,
  Timer,
  Send,
  FileText,
  FolderOpen,
  Globe,
  UserSearch,
  UserX,
  CalendarDays,
  ClipboardList,
  MessageSquare,
  CheckSquare,
  Users,
  QrCode,
  Receipt,
  Archive,
  History,
  Settings,
  HelpCircle,
  Building2,
  Link2,
  Bot,
  BookOpenCheck,
  Phone,
  Calculator,
  Plug,
  Shield,
  Users2,
  FileDown,
  Repeat,
  Landmark,
  ShoppingCart,
  Wallet,
  FileSpreadsheet,
  Package,
  CircleDot,
  PackageCheck,
  ShoppingBag,
  Warehouse,
  Drill,
  ListChecks,
  ChevronRight,
  Mail,
  Sparkles,
  type LucideIcon,
  ClipboardCheck,
  FileMinus2,
  Plane,
  Truck,
  ShieldCheck,
  Gift,
  Orbit,
  Factory,
  IdCard,
  ShieldAlert,
  Dumbbell,
  Wrench,
  Ticket,
  ChefHat,
  KeyRound,
  CreditCard,
  Clock,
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
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { useAuth } from '@/lib/auth'
import { useApp } from '@/lib/context'
import { T as TIRES_T } from '@/lib/przechowalnia/texts'
import { ET as EQUIPMENT_T } from '@/lib/equipment/texts'
import { T as BOOKINGS_T } from '@/lib/bookings/texts'
import { refreshUnreadMessages, useUnreadMessages } from '@/lib/messages/unread-store'
import { ModeSwitcher } from '@/components/mode-switcher'
import { isPersonalPath } from '@/components/personal/account-type-switcher'
import { PersonalNav } from '@/components/personal/personal-nav'
import { moduleGranted, moduleOn, useCompanyAccess } from '@/lib/use-company-access'
import { moduleForPath } from '@/lib/modules'
import { isCompanyAccountantRole, isOwnerToolPath } from '@/lib/auth/accountant-hidden'
import { DemoWishlistNav } from '@/components/demo/demo-wishlist-nav'
import { accountingScope, scopeForPath } from '@/lib/tax-forms'
import { isTeamAdminRole, type ViewArea } from '@/lib/team'
import { canUseSiMsk } from '@/lib/si-msk/roles'
import { Avatar, AvatarFallback } from '@/components/ui/avatar'
import { Badge } from '@/components/ui/badge'
import { buildPanelV2, CLIENTS_TABS, hrefScore } from '@/components/nav/panel-v2'
import {
  CLIENT_MENU_V2,
  CLIENT_SIDEBAR_ORDER_V1,
  CLIENT_SIDEBAR_ORDER_V2,
  PURCHASES_HREF,
  regroupClientMenu,
} from '@/components/nav/client-menu-version'
import { buildFirmWorkspace, buildOfficeWorkspace } from '@/components/nav/workspace-v2'
import { useHrPinned } from '@/components/nav/use-hr-pinned'
import { useFeature } from '@/lib/feature-flags/client'
import { usePanelVersion } from '@/components/nav/use-panel-version'

const TIRES_TITLE = TIRES_T.module
const BOOKINGS_TITLE = BOOKINGS_T.module

/** search: parametry adresu (bez „?”) – podaje je menu boczne, żeby podświetlić pozycje z zakładką w adresie. */
export function useNavModel(search = '') {
  const pathOf = (href: string) => href.split('?')[0]
  const pathname = usePathname() || ''
  const { currentUser, viewMode, activeCompany, activeRole } = useApp()
  const { currentUser: authUser } = useAuth()
  // Nieprzeczytane wiadomości + dokumenty do mojego podpisu w wybranej firmie (wspólny licznik z nagłówkiem)
  const messageCounts = useUnreadMessages(activeCompany?.id)
  useEffect(() => {
    refreshUnreadMessages()
  }, [pathname])
  const messageBadge =
    messageCounts && messageCounts.unread + messageCounts.to_sign > 0
      ? messageCounts.unread + messageCounts.to_sign
      : null

  const getInitials = (name: string) => {
    return name
      .split(' ')
      .map(n => n[0])
      .join('')
      .toUpperCase()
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
    : isSuperAdmin ||
      String(activeRole) === 'owner' ||
      activeRole === 'super_admin' ||
      activeRole === 'accountant_admin' ||
      activeRole === 'company_owner' ||
      activeRole === 'company_admin'

  // Zakres księgowości wg formy prawnej i opodatkowania wybranej firmy (JDG nie widzi planu kont i CIT, sp. z o.o. – KPiR).
  // Działy, które nie dotyczą firmy, w ogóle nie pokazują się w menu; można je włączyć ręcznie
  // w Ustawieniach programu → „Księgowość wg formy firmy” (moduleAccess.scopeOn).
  const scope = accountingScope(activeCompany, moduleAccess?.scopeOn)
  const kpirTitle = !scope.known
    ? 'KPiR i ewidencja ryczałtu'
    : scope.ryczalt
      ? 'Ewidencja przychodów (ryczałt)'
      : 'KPiR'
  const scopeVisible = (href: string) => {
    const need = scopeForPath(href.split('?')[0])
    return !need || scope[need]
  }

  // Menu księgowej: najczęstsze pozycje na górze, reszta w rozwijanych grupach (jak u klienta)
  type AccountantNavItem = { title: string; icon: LucideIcon; href: string; badge?: number | null }
  const accountantTopItems: AccountantNavItem[] = [
    { title: 'Panel księgowej', icon: LayoutDashboard, href: '/' },
    { title: 'Mój dzień', icon: CalendarCheck, href: '/moj-dzien' },
    { title: 'Moi klienci', icon: Building2, href: '/companies' },
    { title: 'Tablica statusów', icon: LayoutGrid, href: '/companies/statusy' },
    { title: 'KSeF klientów', icon: FileDown, href: '/companies/ksef' },
    { title: 'Przegląd form opodatkowania', icon: Scale, href: '/companies/forma-opodatkowania' },
    { title: 'ZUS klientów', icon: Shield, href: '/companies/zus' },
    { title: 'Czas pracy i rentowność', icon: Timer, href: '/companies/czas-pracy' },
    { title: 'Kalendarz terminów', icon: CalendarClock, href: '/kalendarz' },
    { title: 'JPK i UPO klientów', icon: FileCheck2, href: '/jpk-klientow' },
    { title: 'Fakturowanie biura', icon: Receipt, href: '/biuro/faktury' },
    // AML (фінмоніторинг) бюро: картки клієнтів, готівкові операції, реєстр повідомлень, правила і навчання – /biuro/aml
    { title: 'AML (pranie pieniędzy)', icon: ShieldCheck, href: '/biuro/aml' },
    { title: 'Rozliczenie miesiąca', icon: Calculator, href: '/rozliczenie' },
    { title: 'Faktury z KSeF', icon: FileDown, href: '/ksef' },
    { title: 'Wiadomości', icon: Mail, href: '/messages', badge: messageBadge },
    // Poczta: własne firmowe skrzynki e-mail osoby (IMAP/SMTP, Microsoft 365)
    { title: 'Poczta', icon: AtSign, href: '/poczta' },
    // Analiza plików Excel/CSV poleceniem do MiSKi (porównaj, zsumuj, podziel, PDF)
    { title: 'Analiza plików Excel', icon: FileSpreadsheet, href: '/analiza-plikow' },
  ]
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
        { title: 'Lista braków', icon: ListChecks, href: '/braki' },
        { title: 'Checklisty JDG', icon: ClipboardList, href: '/checklists' },
        { title: 'Protokoły przekazania dokumentów', icon: ClipboardList, href: '/companies/protokoly-przekazania' },
        // Panel Bomba: przejęcie klienta od poprzedniego biura – /przeniesienie
        { title: 'Panel Bomba – dane ze starego biura', icon: Bomb, href: '/przeniesienie' },
        // AML biura: karty klientów, transakcje gotówkowe, rejestr zgłoszeń, procedura – /biuro/aml
        { title: 'AML (pranie pieniędzy)', icon: ShieldCheck, href: '/biuro/aml' },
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
        { title: 'Реєстр ПДВ', icon: FileSpreadsheet, href: '/invoices/vat' },
        { title: 'VAT-UE, VAT-27, złe długi', icon: FileCheck2, href: '/invoices/vat/informacje' },
        { title: 'Wyślij podatki klientowi', icon: Send, href: '/tax-obligations' },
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
        // Strażnik cen transferowych: lista firm powiązanych, progi i terminy TPR
        { title: 'Roczne PIT', icon: FileSignature, href: '/pit-roczne' },
        { title: 'Pełna księgowość: plan kont, dziennik', icon: BookCopy, href: '/ksiegowosc' },
        { title: 'Rozrachunki i windykacja', icon: Scale, href: '/ksiegowosc/rozrachunki' },
        { title: 'Potwierdzenia sald', icon: FileCheck2, href: '/ksiegowosc/potwierdzenia-sald' },
        {
          title: scope.known && !scope.cit ? 'Звітність і закриття року' : 'Звітність, прибуток, закриття року',
          icon: FileBarChart,
          href: '/ksiegowosc/sprawozdania',
        },
      ],
    },
    {
      id: 'acc-com',
      title: 'Komunikacja',
      icon: MessageSquare,
      items: [
        { title: 'WhatsApp', icon: MessageSquare, href: '/whatsapp' },
        { title: 'Centrum AI', icon: Bot, href: '/ai-center' },
        { title: 'MiSKa', icon: Sparkles, href: '/si-msk' },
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
        { title: 'Listy płac od kadr', icon: Receipt, href: '/listy-plac-od-kadr' },
        { title: 'Rozliczenie wypłat', icon: Scale, href: '/hr/rozliczenie-wyplat' },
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
  const ownerToolsHidden =
    viewMode === 'accountant' ||
    (!!moduleAccess && !moduleAccess.isSuperAdmin && isCompanyAccountantRole(moduleAccess.role))
  // Kadry i płace (/hr/…) w Panelu księgowej tylko dla osoby z uprawnieniem „Kadry i płace” w tej firmie
  // (księgowa bez profilu kadrowego nie widzi m.in. Stanowisk i jawności płac; serwer i tak wymaga 'hr')
  const hrHidden = (href: string) =>
    viewMode === 'accountant' && /^\/hr(\/|$|\?)/.test(href) && !!moduleAccess && !moduleAccess.view.hr
  // „Listy płac od kadr”: księgowa z pełnymi Kadrami albo z samym podglądem list płac (kadry prowadzi kto inny)
  const payrollViewHidden = (href: string) =>
    href === '/listy-plac-od-kadr' &&
    !!moduleAccess &&
    !moduleAccess.isSuperAdmin &&
    !canSeePayrollLists(moduleAccess.permissions)
  /** Moduł włączony i dostępny (bez patrzenia na to, co ktoś schował z menu) */
  const moduleAllowed = (href: string) => {
    if (ownerToolsHidden && isOwnerToolPath(href)) return false
    if (hrHidden(href)) return false
    // MiSK Україна: ekrany tylko-PL (KSeF, ZUS, JPK, PIT…) są wyłączone
    if (isPlOnlyPath(href)) return false
    const m = moduleForPath(href)
    if (m === 'site_workers' && !(moduleAccess?.view.site_workers ?? false)) return false
    return !m || moduleOn(moduleAccess, m)
  }
  /** Schowane tylko z menu (moduł w „Moduły w moim menu” albo pojedyncza zakładka) – zostaje w „Więcej” (hiddenMenuItems) */
  const menuHidden = (href: string) => {
    const m = moduleForPath(href)
    return (
      (!!m && !!moduleAccess?.hiddenModules?.includes(m)) ||
      !!moduleAccess?.hiddenTabs?.includes(href) ||
      !!moduleAccess?.companyHiddenTabs?.includes(href)
    )
  }
  const moduleVisible = (href: string) => moduleAllowed(href) && !menuHidden(href)
  const accountantNavGroups = allAccountantNavGroups
    .map(group => ({
      ...group,
      items: group.items.filter(item => moduleVisible(item.href) && scopeVisible(item.href)),
    }))
    .filter(group => group.items.length > 0)
  // Podświetlamy jedną pozycję: najdłuższy adres pasujący do bieżącej strony (także podstrony)
  const activeAccountantHref = [...accountantTopItems, ...accountantNavGroups.flatMap(g => g.items)]
    .map(item => item.href)
    .filter(href => pathname === href || (href !== '/' && pathname.startsWith(href + '/')))
    .sort((a, b) => b.length - a.length)[0]
  const activeAccountantGroupId = accountantNavGroups.find(g => g.items.some(i => i.href === activeAccountantHref))?.id

  // Panel księgowej 2.0 (beta): 7 głównych zakładek w firmie; te same filtry modułów i formy firmy co w 1.0
  const [panelVersion, setPanelVersion] = usePanelVersion()
  const panelV2 = viewMode === 'accountant' && panelVersion === '2'
  const v2Visible = <T extends { href: string }>(items: T[]) =>
    items.filter(item => {
      const path = item.href.split('?')[0]
      return moduleVisible(path) && scopeVisible(path)
    })
  // Administrator biura (konto, które założyło biuro) i superadmin: „Zespół i obciążenie” w Zarządzaniu biurem.
  // W „Podglądzie jako” liczy się oglądana osoba, więc pozycji nie ma.
  const officeAdmin = !preview && isOfficeAdminRole(authUser?.role)
  const v2Raw = buildPanelV2(scope, messageBadge, { officeAdmin })
  const v2 = {
    office: v2Visible(v2Raw.office),
    main: v2Raw.main.map(s => ({ ...s, items: v2Visible(s.items) })).filter(s => s.items.length > 0),
    more: v2Raw.more.map(s => ({ ...s, items: v2Visible(s.items) })).filter(s => s.items.length > 0),
  }
  // Zakładki „Klienci” (przeglądy wszystkich klientów) – te same filtry modułów i formy firmy co menu
  const clientsTabs = v2Visible(CLIENTS_TABS)

  // Menu klienta: kilka stałych pozycji na górze, reszta w rozwijanych grupach
  // area: obszar, do którego trzeba mieć dostęp (brak = widzi każdy członek firmy)
  type ClientNavItem = {
    title: string
    icon: LucideIcon
    href: string
    area?: ViewArea
    badge?: number | null
    siMsk?: boolean
    investor?: boolean
    also?: string[]
    ownCost?: boolean
  }
  type ClientNavGroup = { id: string; title: string; icon: LucideIcon; items: ClientNavItem[] }

  const clientTopItems: ClientNavItem[] = [
    { title: 'Panel klienta', icon: LayoutDashboard, href: '/client', area: 'accounting' },
    { title: 'Zestawienia', icon: BarChart3, href: '/client/reports', area: 'reports' },
    // Wiadomości z plikami (np. do podpisu): dla każdej roli w firmie
    { title: 'Wiadomości', icon: Mail, href: '/messages', badge: messageBadge },
    // Poczta: własne firmowe skrzynki e-mail osoby (IMAP/SMTP, Microsoft 365)
    { title: 'Poczta', icon: AtSign, href: '/poczta' },
    // Historia rozmów WhatsApp z MiSKa: każdy członek firmy widzi rozmowy swojej firmy (serwer sprawdza dostęp)
    { title: 'WhatsApp', icon: MessageSquare, href: '/whatsapp' },
    // MiSKa: Właściciel, Administrator i Księgowa (serwer sprawdza to samo)
    { title: 'MiSKa', icon: Sparkles, href: '/si-msk', siMsk: true },
    // Analiza plików Excel/CSV poleceniem do MiSKi: każdy członek firmy (plik zostaje w przeglądarce)
    { title: 'Analiza plików Excel', icon: FileSpreadsheet, href: '/analiza-plikow' },
    // Program polecający: zawsze na wierzchu pod MiSKą, dla każdej osoby (każdy widzi tylko swoje polecenia);
    // chowa go wyłączenie modułu „Program polecający” w Ustawieniach programu → Moduły
    { title: 'Program polecający', icon: Gift, href: '/program-polecajacy' },
    // Osoba, która jest też protokolantem innej firmy: wejście do jej panelu protokołów
    ...(authUser?.protocol_writer
      ? [{ title: 'Moje protokoły (protokolant)', icon: ClipboardCheck, href: '/protokolant' }]
      : []),
  ]

  const legacyClientNavGroups: ClientNavGroup[] = [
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
        { title: TIRES_TITLE, icon: CircleDot, href: '/przechowalnia', area: 'invoices' },
        // Historia pojazdów (moduł włączany na życzenie): detailing, myjnia, oklejanie – auta klientów po numerze rejestracyjnym
        { title: 'Historia pojazdów', icon: Car, href: '/historia-pojazdow', area: 'invoices' },
        // Zlecenia serwisowe (moduł włączany na życzenie): karta naprawy, części, robocizna, link dla klienta
        { title: 'Zlecenia serwisowe', icon: Wrench, href: '/zlecenia', area: 'invoices' },
        // Karnety i pakiety usług (moduł włączany na życzenie)
        { title: 'Karnety i pakiety usług', icon: Ticket, href: '/karnety', area: 'invoices' },
        // Receptury i koszt dania (moduł włączany na życzenie)
        { title: 'Receptury i koszt dania', icon: ChefHat, href: '/receptury', area: 'invoices' },
        // Najem lokali i rozliczanie mediów (moduł włączany na życzenie)
        { title: 'Najem lokali i rozliczanie mediów', icon: KeyRound, href: '/najem', area: 'invoices' },
        // Wypożyczalnia sprzętu (moduł włączany na życzenie)
        { title: 'Wypożyczalnia sprzętu', icon: CalendarClock, href: '/wypozyczalnia', area: 'invoices' },
        // Czas pracy na zleceniach (moduł włączany na życzenie)
        { title: 'Czas pracy na zleceniach', icon: Clock, href: '/czas-zlecen', area: 'invoices' },
        // Gwarancje i reklamacje (moduł włączany na życzenie): rejestr z terminami odpowiedzi
        { title: 'Gwarancje i reklamacje', icon: ShieldCheck, href: '/reklamacje', area: 'invoices' },
        // Wizyty i rezerwacje (moduł włączany na życzenie): kalendarz wizyt, propozycje terminów SMS/WhatsApp, przypomnienia
        { title: BOOKINGS_TITLE, icon: CalendarClock, href: '/wizyty', area: 'invoices' },
        // Przetargi publiczne (e-Zamówienia, TED) – wspólna lista pobierana codziennie rano
        // Protokoły odbioru auta (myjnia, oklejanie): w menu dla firm z autami klientów; pozostałe wchodzą z listy ofert
        ...(activeCompany?.demo_kind === 'auto'
          ? [
              {
                title: 'Protokoły odbioru',
                icon: ClipboardCheck,
                href: '/invoices/offers/protokoly',
                area: 'invoices' as ViewArea,
              },
            ]
          : []),
        // Protokoły odbioru robót od protokolantów (zatwierdzanie i faktura z protokołu)
        { title: 'Protokoły odbioru robót', icon: ClipboardList, href: '/invoices/protokoly-robot', area: 'invoices' },
        // Odwrotnie: zleceniodawca prosi podwykonawcę o prawo sporządzania jego protokołów (link do przyjęcia)
        {
          title: 'Zostań protokolantem firmy',
          icon: ClipboardPen,
          href: '/invoices/zostan-protokolantem',
          area: 'invoices',
        },
        { title: 'Cennik usług i produktów', icon: ListChecks, href: '/invoices/price-list', area: 'invoices' },
      ],
    },
    {
      id: 'documents',
      title: 'Dokumenty i księgowość',
      icon: FolderOpen,
      items: [
        // Umowy firmy (/client/contracts) i Licencje (/client/licenses) to zakładki u góry Moich dokumentów – bez osobnych pozycji w menu
        {
          title: 'Moje dokumenty',
          icon: FolderOpen,
          href: '/client/documents',
          area: 'documents',
          also: ['/client/contracts', '/client/licenses', '/client/kontrole'],
        },
        // WZ od dostawców: każdy członek firmy (pracownik widzi tylko swoje); moduł Projekty
        { title: 'Накладні від постачальників', icon: PackageCheck, href: '/invoices/wz-od-dostawcow' },
        // Faktury zlecone do zapłaty z kodem QR przelewu (właściciel skanuje je aplikacją banku)
        { title: 'До оплати', icon: QrCode, href: '/invoices/do-zaplacenia', area: 'documents' },
        // Rachunki firmy z zakładką „Wyciągi bankowe” (/invoices/bank) u góry strony – bez osobnej pozycji w menu
        {
          title: 'Rachunki firmy',
          icon: Wallet,
          href: '/invoices/bank/accounts',
          area: 'bank',
          also: ['/invoices/bank', '/invoices/bank/kasa', '/invoices/bank/pozyczki'],
        },
        { title: 'Податки та ЄСВ', icon: Calculator, href: '/client/taxes', area: 'documents' },
        // Księga (KPiR / ewidencja ryczałtu) do wglądu: zapisy, „Zestawienie sum”, wydruk; zmienia ją tylko księgowa
        { title: kpirTitle, icon: BookOpen, href: '/ksiegi', area: 'finance' },
        // Uproszczona ewidencja NGO: prowadzi ją sama organizacja (skarbnik) – nie tylko podgląd
        { title: 'Środki trwałe i wyposażenie', icon: Building, href: '/ksiegi/srodki-trwale', area: 'finance' },
        { title: 'Реєстр ПДВ', icon: FileSpreadsheet, href: '/invoices/vat', area: 'finance' },
        // Strażnik cen transferowych: lista firm powiązanych, suma transakcji w roku, terminy TPR
      ],
    },
    {
      // Agencja pracy (moduł włączany na życzenie): osobny dział z projektami, ludźmi, godzinami i dokumentami
      id: 'agency',
      title: 'Agencja pracy',
      icon: UserSearch,
      // Te same części co zakładki na ekranie (lib/work-agency/tabs.ts); „Zespół” prowadzi Właściciel i Administrator
      items: [
        {
          title: 'Projekty',
          icon: FolderKanban,
          href: '/agencja-pracy?tab=projekty',
          area: 'hr',
          also: ['/agencja-pracy'],
        },
        { title: 'Gdzie kto pracuje', icon: LayoutGrid, href: '/agencja-pracy?tab=tablica', area: 'hr' },
        { title: 'Godziny i rozliczenia', icon: CalendarClock, href: '/agencja-pracy?tab=godziny', area: 'hr' },
        { title: 'Kandydaci', icon: UserSearch, href: '/agencja-pracy?tab=kandydaci', area: 'hr' },
        { title: 'Zamówienia', icon: ClipboardList, href: '/agencja-pracy?tab=zamowienia', area: 'hr' },
        { title: 'Pracownicy', icon: Users, href: '/agencja-pracy?tab=pracownicy', area: 'hr' },
        { title: 'Dokumenty', icon: FolderOpen, href: '/agencja-pracy?tab=dokumenty', area: 'hr' },
        { title: 'Zespół', icon: Users2, href: '/agencja-pracy?tab=zespol', area: 'team' },
        { title: 'Obowiązki agencji', icon: ShieldCheck, href: '/agencja-pracy?tab=obowiazki', area: 'hr' },
        { title: 'Strona internetowa', icon: Globe, href: '/agencja-pracy?tab=strona', area: 'hr' },
        { title: 'Jak zacząć', icon: ListChecks, href: '/agencja-pracy?tab=start', area: 'hr' },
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
      // Produkcja (moduły włączane w Ustawieniach programu): karty wyrobów, zamówienia zakupu, niezgodności
      id: 'production',
      title: 'Produkcja',
      icon: Factory,
      items: [
        { title: 'Karty produktów', icon: IdCard, href: '/produkcja/karty', area: 'invoices' },
        { title: 'Zamówienia zakupu', icon: ClipboardList, href: '/produkcja/zamowienia', area: 'documents' },
        { title: 'Niezgodności i reklamacje', icon: ShieldAlert, href: '/produkcja/niezgodnosci', area: 'invoices' },
      ],
    },
    {
      id: 'company',
      title: 'Firma',
      icon: Building2,
      items: [
        // Dostępy firmy: każda osoba (Właściciel i Administrator zarządzają, pozostali widzą „Moje dostępy”)
        { title: 'Dostępy firmy', icon: Users, href: '/client/my-accountants' },
        // BHP i obowiązki: lista dla branży firmy z odhaczaniem (co przygotować, na co uważać, co już mam)
        { title: 'BHP i obowiązki', icon: ClipboardCheck, href: '/client/bhp-i-obowiazki' },
        { title: 'Moje polisy', icon: Shield, href: '/client/insurance', area: 'fleet' },
        { title: 'Pojazdy', icon: Car, href: '/client/vehicles', area: 'fleet' },
        // Karty paliwowe (moduł włączany na życzenie)
        { title: 'Karty paliwowe', icon: CreditCard, href: '/karty-paliwowe', area: 'fleet' },
        { title: 'Leasingi', icon: FileSignature, href: '/client/leases', area: 'fleet' },
        // Огляди обладнання: ОТК, устаткування підвищеної небезпеки, тахографи, сервіс авто, машин і інструменту
        { title: EQUIPMENT_T.menu, icon: HardHat, href: '/client/badania-sprzetu', area: 'fleet' },
        // Magazyn i Narzędzia w „Firma”; uprawnienie z obszaru Faktury
        { title: 'Magazyn', icon: Warehouse, href: '/invoices/warehouse', area: 'invoices' },
        // Narzędzia (moduł włączany na życzenie): ewidencja elektronarzędzi z kodami QR, gdzie jest narzędzie
        // Koszt własny całego MiSK (AI, Vercel, Supabase, SMS, WhatsApp) – tylko w firmie, która prowadzi MiSK
        { title: 'Koszt MiSK', icon: Calculator, href: '/client/koszt-misk', ownCost: true },
      ],
    },
  ]

  // Menu przedsiębiorcy (etap 1, 17.12.2026): Sprzedaż / Zakupy i koszty / Pieniądze / Księgowość (podgląd).
  // Te same pozycje i uprawnienia, inne grupy; CLIENT_MENU_V2 = false przywraca dawny układ.
  const allClientNavGroups: ClientNavGroup[] = CLIENT_MENU_V2
    ? regroupClientMenu(legacyClientNavGroups, {
        // Zakładka „Zakupy” listy faktur jako osobna pozycja (ten sam ekran, to samo uprawnienie co Faktury)
        purchases: { title: 'Zakupy', icon: ShoppingCart, href: PURCHASES_HREF, area: 'invoices' },
        icons: { purchases: ShoppingCart, money: Wallet, books: BookOpen },
      })
    : legacyClientNavGroups

  // Pokazujemy tylko to, do czego osoba ma dostęp w wybranej firmie; puste grupy znikają.
  // Dopóki dostęp się wczytuje, widać tylko pozycje bez obszaru.
  const companyAccess = useCompanyAccess(viewMode === 'client' ? activeCompany?.id : null)
  // Pracownik (widzi tylko to, co sam dodał): w menu wyłącznie „Moje dokumenty” i „WZ od dostawców”
  const ownOnlyHidden = (href: string) =>
    !!companyAccess?.ownOnly &&
    href !== '/client/documents' &&
    href !== '/invoices/wz-od-dostawcow' &&
    href !== '/program-polecajacy' &&
    href !== '/poczta' &&
    href !== '/hr/listy-godzin' &&
    href !== '/client/my-accountants'
  const clientItemAllowed = (item: ClientNavItem) =>
    (!('ownCost' in item) || !!companyAccess?.ownCost) &&
    (!item.area ||
      (companyAccess?.view[item.area] ?? false) ||
      moduleGranted(companyAccess, moduleForPath(pathOf(item.href)))) &&
    moduleAllowed(pathOf(item.href)) &&
    scopeVisible(item.href) &&
    !ownOnlyHidden(item.href)
  const clientNavGroups = allClientNavGroups
    .map(group => ({
      ...group,
      items: group.items.filter(item => clientItemAllowed(item) && !menuHidden(pathOf(item.href))),
    }))
    .filter(group => group.items.length > 0)
  const visibleTopItems = clientTopItems.filter(item =>
    !moduleVisible(item.href) || ownOnlyHidden(item.href)
      ? false
      : item.siMsk
        ? !!companyAccess && canUseSiMsk(companyAccess.role, companyAccess.isSuperAdmin)
        : item.investor
          ? !!authUser?.investor ||
            (!!companyAccess && (companyAccess.isSuperAdmin || companyAccess.role === 'company_owner'))
          : !item.area || (companyAccess?.view[item.area] ?? false),
  )

  const clientNavItems = [...visibleTopItems, ...clientNavGroups.flatMap(group => group.items)]

  // Kolejność menu bocznego klienta: praca na górze, komunikacja na dole.
  // Pojedyncze pozycje (href) i grupy (group:id) przeplatają się; czego nie ma na liście, trafia na koniec.
  const clientSidebarOrder = CLIENT_MENU_V2 ? CLIENT_SIDEBAR_ORDER_V2 : CLIENT_SIDEBAR_ORDER_V1
  type ClientSidebarEntry =
    { kind: 'item'; key: string; item: ClientNavItem } | { kind: 'group'; key: string; group: ClientNavGroup }
  const clientSidebarEntries: ClientSidebarEntry[] = [
    ...visibleTopItems.map(item => ({ kind: 'item' as const, key: item.href, item })),
    ...clientNavGroups.map(group => ({ kind: 'group' as const, key: `group:${group.id}`, group })),
  ]
  const orderRank = (key: string) => {
    const i = clientSidebarOrder.indexOf(key)
    return i === -1 ? clientSidebarOrder.length : i
  }
  clientSidebarEntries.sort((a, b) => orderRank(a.key) - orderRank(b.key))

  // Etap 4 (17.12.2026): „Zarządzanie” = te same pozycje co sekcje ekranu Ustawienia, w tej samej kolejności
  const managementNavItems = [
    ...(SETTINGS_V2
      ? [
          {
            title: SETTINGS_V2 ? 'Dane firmy' : 'Firmy',
            icon: Building2,
            href: '/companies',
            badge: null,
            requiresAdmin: true,
          },
          {
            title: 'Dostępy firmy',
            icon: Users,
            href: '/client/my-accountants',
            badge: null,
            requiresAdmin: true,
          },
          {
            title: SETTINGS_V2 ? 'Integracje: KSeF, bank, e-mail' : 'Integracje',
            icon: Plug,
            href: '/integrations',
            badge: null,
            requiresAdmin: true,
          },
          {
            title: 'Integracja WhatsApp',
            icon: MessageSquare,
            href: '/settings/whatsapp',
            badge: null,
            requiresAccountant: true,
          },
          {
            title: 'Numery telefonów',
            icon: Phone,
            href: '/settings/phones',
            badge: null,
            requiresAdmin: true,
          },
          {
            title: SETTINGS_V2 ? 'Historia faktur' : 'Historia działań',
            icon: History,
            href: '/activity',
            badge: null,
          },
          {
            title: 'Archiwum',
            icon: Archive,
            href: '/archive',
            badge: null,
          },
          {
            title: 'Ustawienia firmy',
            icon: Settings,
            href: '/settings',
            badge: null,
            requiresAdmin: true,
          },
        ]
      : [
          {
            title: 'Dostępy firmy',
            icon: Users,
            href: '/client/my-accountants',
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
            title: SETTINGS_V2 ? 'Dane firmy' : 'Firmy',
            icon: Building2,
            href: '/companies',
            badge: null,
            requiresAdmin: true,
          },
          {
            title: SETTINGS_V2 ? 'Integracje: KSeF, bank, e-mail' : 'Integracje',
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
            title: SETTINGS_V2 ? 'Historia faktur' : 'Historia działań',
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
        ]),
  ].filter(item => {
    if (item.requiresAdmin && !isAdmin) return false
    if (item.requiresAccountant && !isAccountant) return false
    // Tryb użytkownika ma „Dostępy firmy” w grupie Firma, więc tu nie powtarzamy
    if (item.href === '/client/my-accountants' && viewMode === 'client') return false
    return true
  })

  // Podświetlamy tylko jedną pozycję: najdłuższy adres pasujący do bieżącej strony
  // (`also` – ekrany bez własnej pozycji, np. Wyciągi bankowe w Rachunkach firmy, Umowy w Moich dokumentach)
  // Z parametrami w adresie (search): „Zakupy” (/invoices?tab=purchases) wygrywa z „Faktury” na zakładce Zakupy
  let activeClientHref: string | undefined
  let activeClientScore = -1
  for (const item of clientNavItems)
    for (const path of [item.href, ...(item.also ?? [])]) {
      const score = hrefScore(path, pathname, search)
      if (score > activeClientScore) {
        activeClientHref = item.href
        activeClientScore = score
      }
    }
  const activeClientGroupId = clientNavGroups.find(group =>
    group.items.some(item => item.href === activeClientHref),
  )?.id

  // Pozycje schowane, bo moduł jest wyłączony w Ustawieniach programu (ekran „Więcej” pokazuje je osobno)
  const hiddenModuleItems = (
    viewMode === 'accountant'
      ? [...accountantTopItems, ...allAccountantNavGroups.flatMap(g => g.items)]
      : [...clientTopItems, ...allClientNavGroups.flatMap(g => g.items)]
  ).filter(
    (item, i, arr) =>
      !moduleAllowed(pathOf(item.href)) &&
      !(ownerToolsHidden && isOwnerToolPath(item.href)) &&
      !hrHidden(item.href) &&
      arr.findIndex(x => x.href === item.href) === i,
  )
  // Pozycje schowane z menu, ale nadal dostępne tej osobie (ekran „Więcej” pokazuje je z linkiem)
  const hiddenMenuItems = (
    viewMode === 'accountant'
      ? [...accountantTopItems, ...allAccountantNavGroups.flatMap(g => g.items)].filter(
          item => moduleAllowed(item.href) && scopeVisible(item.href),
        )
      : [...clientTopItems, ...allClientNavGroups.flatMap(g => g.items)].filter(
          item =>
            clientItemAllowed(item) &&
            (!item.siMsk || (!!companyAccess && canUseSiMsk(companyAccess.role, companyAccess.isSuperAdmin))),
        )
  ).filter((item, i, arr) => menuHidden(pathOf(item.href)) && arr.findIndex(x => x.href === item.href) === i)

  // Nowy układ (flaga workspace_v2): te same, już przefiltrowane pozycje w nowym drzewie
  const workspaceOn = useFeature('workspace_v2').on
  // Kadry w głównym menu: przypięte przez osobę albo gdy to jej jedyna praca (rola bez Panelu klienta)
  const [hrPin, setHrPinned] = useHrPinned(activeCompany?.id)
  const hrPinned = hrPin || !visibleTopItems.some(i => i.href === '/client')
  const workspace = !workspaceOn
    ? null
    : viewMode === 'accountant'
      ? {
          kind: 'office' as const,
          ...buildOfficeWorkspace({
            office: [...v2.office, ...clientsTabs],
            client: [...v2.main, ...v2.more],
            classic: [...accountantTopItems, ...accountantNavGroups.flatMap(g => g.items)],
            management: managementNavItems,
          }),
        }
      : { kind: 'firm' as const, ...buildFirmWorkspace(clientNavItems, managementNavItems, { hrPinned }) }

  return {
    workspace,
    /** Uprawnienia w firmie jeszcze się wczytują: menu ma na razie tylko pozycje dostępne dla każdego */
    accessLoading: viewMode === 'client' && !!activeCompany && !companyAccess,
    hrPin,
    setHrPinned,
    pathname,
    viewMode,
    activeCompany,
    getInitials,
    isAccountant,
    isAdmin,
    messageBadge,
    accountantTopItems,
    accountantNavGroups,
    activeAccountantHref,
    activeAccountantGroupId,
    visibleTopItems,
    clientNavGroups,
    clientNavItems,
    clientSidebarEntries,
    activeClientHref,
    activeClientGroupId,
    managementNavItems,
    hiddenModuleItems,
    hiddenMenuItems,
    scope,
    panelVersion,
    setPanelVersion,
    panelV2,
    v2,
    clientsTabs,
  }
}

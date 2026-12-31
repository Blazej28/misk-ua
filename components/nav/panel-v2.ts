import { T as TIRES_T } from '@/lib/przechowalnia/texts'
import { T as BOOKINGS_T } from '@/lib/bookings/texts'
// Panel księgowej 2.0 (beta): po wejściu w firmę klienta tylko 7 głównych zakładek
// (Sprzedaż, Koszty, Bank, ZUS, Podatki, Wyślij podatki klientowi, Środki trwałe), sprawy całego biura w „Panel biura”,
// rzadziej używane działy pod „Więcej”. Ekrany i adresy są te same co w panelu 1.0.
import {
  AtSign,
  UserPlus,
  Bomb,
  CalendarCheck,
  Archive,
  ArrowDownLeft,
  ArrowUpRight,
  Bot,
  BookOpenCheck,
  BookCopy,
  BookOpen,
  Building,
  Building2,
  Calculator,
  CalendarClock,
  CalendarDays,
  Car,
  CheckSquare,
  ClipboardList,
  FileBarChart,
  FileCheck2,
  FileDown,
  FileMinus2,
  FileSignature,
  FileSpreadsheet,
  FileStack,
  FileText,
  FolderKanban,
  FolderOpen,
  Globe,
  UserX,
  HardHat,
  Landmark,
  LayoutDashboard,
  LayoutGrid,
  ListChecks,
  Mail,
  Megaphone,
  MessageSquare,
  CircleDot,
  Package,
  PackageCheck,
  ShoppingBag,
  PenLine,
  Plane,
  Receipt,
  Repeat,
  Scale,
  Send,
  Shield,
  Gift,
  Sparkles,
  Timer,
  Truck,
  Users,
  Users2,
  Wallet,
  NotebookPen,
  Warehouse,
  type LucideIcon,
  ShieldCheck,
  Dumbbell,
  Wrench,
  Ticket,
  ChefHat,
  KeyRound,
  CreditCard,
  Clock,
  Link2,
  UserSearch,
} from 'lucide-react'
import type { AccountingScope } from '@/lib/tax-forms'

export type V2Item = {
  title: string
  href: string
  icon: LucideIcon
  badge?: number | null
  /** Podtytuł w Panelu biura (Klienci, Terminy i płatności…) – pokazywany nad pierwszą pozycją grupy */
  group?: string
  /** Inne adresy, na których ta pozycja ma być podświetlona (np. zakładki „Klienci”) */
  also?: string[]
}
export type V2SectionId = 'sprzedaz' | 'koszty' | 'bank' | 'zus' | 'podatki' | 'wyslij' | 'srodki'
export type V2Section = { id: string; title: string; short: string; icon: LucideIcon; items: V2Item[] }

/** Główne zakładki firmy, kolejność jak u księgowej (Bank osobno – wyciągi dotyczą wpływów i wydatków). */
export const V2_MAIN_IDS: V2SectionId[] = ['sprzedaz', 'koszty', 'bank', 'zus', 'podatki', 'wyslij', 'srodki']

// „Klienci” z zakładkami (etap 2 nawigacji, 17.12.2026): siedem przeglądów wszystkich klientów to jedna pozycja menu,
// a na każdym z tych ekranów u góry są zakładki. Adresy bez zmian, więc stare linki i zakładki w przeglądarce działają.
// CLIENTS_TABS_V2 = false przywraca siedem osobnych pozycji w Panelu biura.
export const CLIENTS_TABS_V2 = true

// „Dziś” (etap 2 nawigacji, 17.12.2026): Panel księgowej (/) i Mój dzień (/moj-dzien) jako jeden ekran startowy
// – w menu jedna pozycja „Dziś”; /moj-dzien zostaje (ta sama lista z pełnym formularzem). false = dwie pozycje jak dawniej.
export const TODAY_V2 = true
export const CLIENTS_TABS: V2Item[] = [
  { title: 'Lista', href: '/companies', icon: Building2 },
  { title: 'Zaproś klienta', href: '/my-link', icon: UserPlus },
  { title: 'Statusy', href: '/companies/statusy', icon: LayoutGrid },
  { title: 'Podatki do wysłania', href: '/tax-obligations/klienci', icon: Send },
]

/** Etap 3 (17.12.2026): grupa „Zarządzanie biurem” w Panelu biura + „Zespół i obciążenie” dla administratora biura */
export const OFFICE_MGMT_V2 = true
export const OFFICE_MGMT_GROUP = 'Zarządzanie biurem'
const OFFICE_MGMT_PATHS = ['/biuro/faktury', '/companies/czas-pracy', '/biuro/aml']

export function buildPanelV2(
  scope: AccountingScope,
  messageBadge?: number | null,
  opts: { officeAdmin?: boolean } = {},
) {
  // Ryczałt: ewidencja przychodów należy do Sprzedaży; KPiR (przychody i koszty) do Podatków
  const ewidencjaInSales = !scope.known || scope.ryczalt
  // Pełne napisy (nie z szablonu), żeby katalog tłumaczeń je znalazł
  const incomeTitle =
    scope.known && scope.cit
      ? scope.vat
        ? 'ПДВ і прибуток за місяць'
        : 'Прибуток за місяць'
      : scope.known && scope.ryczalt
        ? scope.vat
          ? 'Єдиний податок і ПДВ'
          : 'Єдиний податок за місяць'
        : scope.known && scope.kpir
          ? scope.vat
            ? 'ПДФО і ПДВ за місяць'
            : 'ПДФО за місяць'
          : scope.vat
            ? 'Податок і ПДВ за місяць'
            : 'Податок за місяць'
  const kpirTitle = !scope.known ? 'Книга доходів і витрат' : scope.ryczalt ? 'Облік доходів' : 'Книга доходів і витрат'

  // Panel biura w grupach (od 16.12.2026): zamiast 16 pozycji jedna pod drugą – pięć podtytułów
  const officeV1: V2Item[] = [
    { title: 'Mój dzień', icon: CalendarCheck, href: '/moj-dzien', group: 'Na dziś' },
    { title: 'Panel księgowej', icon: LayoutDashboard, href: '/', group: 'Klienci' },
    { title: 'Moi klienci', icon: Building2, href: '/companies', group: 'Klienci' },
    { title: 'Tablica statusów', icon: LayoutGrid, href: '/companies/statusy', group: 'Klienci' },
    // KSeF wszystkich klientów: stan połączeń i tokenów + niezaksięgowane faktury zakupu w jednym miejscu – /companies/ksef
    // MiSKa sprawdza formę opodatkowania klientów i zapisuje rekomendacje w historii – /companies/forma-opodatkowania
    { title: 'Przegląd form opodatkowania', icon: Scale, href: '/companies/forma-opodatkowania', group: 'Klienci' },
    // Panel Bomba: przejęcie klienta od poprzedniego biura (skrytka na pliki, rozpoznawanie, checklista) – /przeniesienie
    { title: 'Panel Bomba – dane ze starego biura', icon: Bomb, href: '/przeniesienie', group: 'Klienci' },
    { title: 'Kalendarz terminów', icon: CalendarClock, href: '/kalendarz', group: 'Terminy i płatności' },
    { title: 'Składki i podatki klientów', icon: Send, href: '/tax-obligations/klienci', group: 'Terminy i płatności' },
    { title: 'ZUS klientów', icon: Shield, href: '/companies/zus', group: 'Terminy i płatności' },
    { title: 'JPK i UPO klientów', icon: FileCheck2, href: '/jpk-klientow', group: 'Terminy i płatności' },
    // Dokumenty wszystkich klientów (nie tylko firmy wybranej w „Pracujesz w firmie”)
    { title: 'Wszystkie dokumenty', icon: Archive, href: '/all-documents?scope=mine' },
    // Faktury biura dla klientów i faktury cykliczne za obsługę (wystawca: firma biura) – /biuro/faktury
    { title: 'Fakturowanie biura', icon: Receipt, href: '/biuro/faktury' },
    // AML (фінмоніторинг) бюро: картки клієнтів, готівкові операції, реєстр повідомлень, правила і навчання – /biuro/aml
    { title: 'AML (pranie pieniędzy)', icon: ShieldCheck, href: '/biuro/aml' },
    { title: 'Protokoły przekazania dokumentów', icon: ClipboardList, href: '/companies/protokoly-przekazania' },
    { title: 'Wiadomości', icon: Mail, href: '/messages', badge: messageBadge, group: 'Komunikacja' },
    // Poczta: własne firmowe skrzynki e-mail osoby (IMAP/SMTP, Microsoft 365)
    { title: 'Poczta', icon: AtSign, href: '/poczta', group: 'Komunikacja' },
    // Jeden komunikat do wielu klientów naraz (rozmowa w Wiadomościach każdego klienta + e-mail) – /companies/komunikaty
    { title: 'Komunikaty do klientów', icon: Megaphone, href: '/companies/komunikaty', group: 'Komunikacja' },
    // Faktury biura dla klientów i faktury cykliczne za obsługę (wystawca: firma biura) – /biuro/faktury
    { title: 'Fakturowanie biura', icon: Receipt, href: '/biuro/faktury', group: 'Biuro' },
    { title: 'Czas pracy i rentowność', icon: Timer, href: '/companies/czas-pracy', group: 'Biuro' },
    // AML biura: karty klientów, transakcje gotówkowe, rejestr zgłoszeń do GIIF, procedura i szkolenia – /biuro/aml
    { title: 'AML (pranie pieniędzy)', icon: ShieldCheck, href: '/biuro/aml', group: 'Biuro' },
    // Analiza plików Excel/CSV poleceniem do MiSKI (porównaj, zsumuj, podziel, PDF) – /analiza-plikow
    { title: 'Analiza plików Excel', icon: FileSpreadsheet, href: '/analiza-plikow', group: 'Biuro' },
  ]
  // Jedna pozycja „Klienci” zamiast siedmiu przeglądów; podświetla się na każdej z ich zakładek
  const clientsPaths = CLIENTS_TABS.map(t => t.href)
  const officeToday: V2Item[] = TODAY_V2
    ? officeV1
        .filter(i => i.href !== '/moj-dzien')
        .map(i =>
          i.href === '/' ? { ...i, title: 'Dziś', icon: CalendarCheck, group: 'Na dziś', also: ['/moj-dzien'] } : i,
        )
    : officeV1
  // Zarządzanie biurem osobno od księgowania: rozliczenia biura, rentowność, AML, przesyłki, zespół (administrator)
  const officeMgmt: V2Item[] = OFFICE_MGMT_V2
    ? [
        ...officeToday.filter(i => !OFFICE_MGMT_PATHS.includes(i.href) && i.group !== 'Biuro'),
        ...officeToday
          .filter(i => i.group === 'Biuro' && !OFFICE_MGMT_PATHS.includes(i.href))
          .map(i => ({ ...i, group: 'Narzędzia' })),
        ...(opts.officeAdmin
          ? [{ title: 'Zespół i obciążenie', icon: Users, href: '/biuro/zespol', group: OFFICE_MGMT_GROUP }]
          : []),
        ...OFFICE_MGMT_PATHS.map(h => officeToday.find(i => i.href === h))
          .filter((i): i is V2Item => !!i)
          .map(i => ({ ...i, group: OFFICE_MGMT_GROUP })),
      ]
    : officeToday
  const office: V2Item[] = CLIENTS_TABS_V2
    ? officeMgmt
        .filter(i => !clientsPaths.includes(i.href) || i.href === '/companies')
        .map(i =>
          i.href === '/companies' ? { ...i, title: 'Klienci', also: clientsPaths.filter(h => h !== '/companies') } : i,
        )
    : officeMgmt

  const main: V2Section[] = [
    {
      id: 'sprzedaz',
      title: 'Przychody / Sprzedaż',
      short: 'Sprzedaż',
      icon: ArrowUpRight,
      items: [
        { title: 'Wystawione faktury', icon: FileText, href: '/invoices?tab=sales' },
        { title: 'Wystaw fakturę', icon: PenLine, href: '/invoices/new' },
        { title: 'Kontrahenci', icon: Users, href: '/invoices/contractors' },
        ...(ewidencjaInSales ? [{ title: kpirTitle, icon: BookOpen, href: '/ksiegi' }] : []),
        { title: 'Faktury cykliczne', icon: Repeat, href: '/invoices/recurring' },
        { title: 'Oferty', icon: FileSignature, href: '/invoices/offers' },
        { title: 'Dowody dostawy', icon: Truck, href: '/invoices/wz' },
        { title: TIRES_T.module, icon: CircleDot, href: '/przechowalnia' },
        { title: 'História vozidiel', icon: Car, href: '/historia-pojazdow' },
        { title: 'Zlecenia serwisowe', icon: Wrench, href: '/zlecenia' },
        { title: 'Najem lokali i rozliczanie mediów', icon: KeyRound, href: '/najem' },
        { title: 'Receptury i koszt dania', icon: ChefHat, href: '/receptury' },
        { title: 'Karnety i pakiety usług', icon: Ticket, href: '/karnety' },
        { title: 'Wypożyczalnia sprzętu', icon: CalendarClock, href: '/wypozyczalnia' },
        { title: 'Gwarancje i reklamacje', icon: ShieldCheck, href: '/reklamacje' },
        { title: 'Wizyty i rezerwacje', icon: CalendarClock, href: '/wizyty' },
        { title: 'Cennik usług i produktów', icon: ListChecks, href: '/invoices/price-list' },
        { title: 'Projekty', icon: FolderKanban, href: '/invoices/projects' },
        { title: 'Czas pracy na zleceniach', icon: Clock, href: '/czas-zlecen' },
        { title: 'Pracownicy na budowach', icon: HardHat, href: '/invoices/projects/pracownicy' },
        { title: 'Magazyn', icon: Warehouse, href: '/invoices/warehouse' },
        { title: 'Rozrachunki i windykacja', icon: Scale, href: '/ksiegowosc/rozrachunki' },
        { title: 'Potwierdzenia sald', icon: FileCheck2, href: '/ksiegowosc/potwierdzenia-sald' },
        { title: 'Noty obciążeniowe i uznaniowe', icon: FileMinus2, href: '/invoices/noty' },
      ],
    },
    {
      id: 'koszty',
      title: 'Koszty',
      short: 'Koszty',
      icon: ArrowDownLeft,
      items: [
        { title: 'Faktury zakupowe', icon: FileText, href: '/invoices?tab=purchases' },
        { title: 'Zdjęcia i dokumenty', icon: FolderOpen, href: '/client/documents' },
        { title: 'Do zatwierdzenia', icon: CheckSquare, href: '/approvals' },
        // Lista braków: o co księgowa prosi klienta za miesiąc (też z banku „Bez pokrycia”)
        { title: 'Lista braków', icon: ListChecks, href: '/braki' },
        { title: 'Dodaj koszt ręcznie', icon: PenLine, href: '/invoices/cost' },
        { title: 'WZ od dostawców', icon: PackageCheck, href: '/invoices/wz-od-dostawcow' },
      ],
    },
    {
      // Bank osobno (od 16.12.2026): wyciągi to wpływy od odbiorców i wydatki, nie tylko koszty
      id: 'bank',
      title: 'Bank',
      short: 'Bank',
      icon: Landmark,
      items: [
        { title: 'Wyciągi bankowe', icon: Landmark, href: '/invoices/bank' },
        { title: 'Rachunki firmy', icon: Wallet, href: '/invoices/bank/accounts' },
      ],
    },
    {
      id: 'zus',
      title: 'ЄСВ',
      short: 'ЄСВ',
      icon: Shield,
      items: [
        // ZUS właściciela: tylko firmy na PIT (spółka CIT płaci ZUS za pracowników w Płacach)
        ...(scope.pit ? [{ title: 'Składki ZUS za miesiąc', icon: Calculator, href: '/rozliczenie?sekcja=zus' }] : []),
        { title: 'Податки та ЄСВ', icon: FolderOpen, href: '/client/taxes' },
      ],
    },
    {
      id: 'podatki',
      title: 'Podatki',
      short: 'Podatki',
      icon: Calculator,
      items: [
        { title: incomeTitle, icon: Calculator, href: '/rozliczenie' },
        { title: 'Реєстр ПДВ', icon: FileSpreadsheet, href: '/invoices/vat' },
        ...(!ewidencjaInSales ? [{ title: kpirTitle, icon: BookOpen, href: '/ksiegi' }] : []),
        { title: 'VAT-UE, VAT-27, złe długi', icon: FileCheck2, href: '/invoices/vat/informacje' },
        { title: 'Roczne PIT', icon: FileSignature, href: '/pit-roczne' },
        {
          title: scope.known && !scope.cit ? 'Звітність і закриття року' : 'Звітність, прибуток, закриття року',
          icon: FileBarChart,
          href: '/ksiegowosc/sprawozdania',
        },
      ],
    },
    {
      // Osobno (od 28.12.2026): VAT, CIT, PIT i ZUS do zapłaty wysyła się klientowi z jednego ekranu – nie należy ani do ZUS, ani do Podatków
      id: 'wyslij',
      title: 'Wyślij podatki klientowi',
      short: 'Wyślij',
      icon: Send,
      items: [{ title: 'Wyślij podatki klientowi', icon: Send, href: '/tax-obligations' }],
    },
    {
      id: 'srodki',
      title: 'Środki trwałe i wyposażenie',
      short: 'Środki',
      icon: Building,
      items: [
        { title: 'Środki trwałe i wyposażenie', icon: Building, href: '/ksiegi/srodki-trwale' },
        { title: 'Pojazdy', icon: Car, href: '/client/vehicles' },
        { title: 'Karty paliwowe', icon: CreditCard, href: '/karty-paliwowe' },
        { title: 'Leasingi', icon: FileSignature, href: '/client/leases' },
      ],
    },
  ]

  const more: V2Section[] = [
    {
      id: 'v2-docs',
      title: 'Dokumenty',
      short: 'Dokumenty',
      icon: FolderOpen,
      items: [
        { title: 'Umowy firmy', icon: FileSignature, href: '/client/contracts' },
        { title: 'Checklisty JDG', icon: ClipboardList, href: '/checklists' },
        // Profil księgowy firmy z „Notatkami księgowej” (wcześniej tylko z linku)
        { title: 'Profil i notatki klienta', icon: NotebookPen, href: '/settings/accounting-profile' },
      ],
    },
    {
      id: 'v2-hr',
      title: 'Kadry i płace',
      short: 'Kadry',
      icon: Users2,
      items: [
        { title: 'Kadry', icon: Users2, href: '/hr' },
        { title: 'Pracownicy', icon: Users, href: '/hr/employees' },
        { title: 'Umowy', icon: FileText, href: '/hr/contracts' },
        { title: 'Listy obecności i rachunki', icon: ClipboardList, href: '/hr/attendance' },
        { title: 'Nieobecności', icon: CalendarDays, href: '/hr/absences' },
        { title: 'Urlopy', icon: CalendarDays, href: '/hr/urlopy' },
        { title: 'Відрядження', icon: Plane, href: '/hr/delegacje' },
        { title: 'Delegowanie za granicę (A1)', icon: Plane, href: '/hr/delegowanie' },
        { title: 'Zaświadczenia o zatrudnieniu', icon: FileText, href: '/hr/zaswiadczenia' },
        { title: 'Stanowiska i jawność płac', icon: Scale, href: '/hr/stanowiska' },
        { title: 'Autozapis do PPK 2027', icon: Repeat, href: '/hr/ppk-autozapis' },
        { title: 'Dokumenty kadrowe', icon: FolderOpen, href: '/hr/documents' },
        { title: 'Dokumentacja BHP i badania', icon: ShieldCheck, href: '/hr/dokumentacja' },
        { title: 'Legalizacja pobytu', icon: Globe, href: '/hr/legalizacja' },
        { title: 'Звірка виплат', icon: Scale, href: '/hr/rozliczenie-wyplat' },
        { title: 'Te same osoby: Kadry i faktury', icon: UserX, href: '/hr/te-same-osoby' },
      ],
    },
    {
      id: 'v2-books',
      title: 'Pełna księgowość',
      short: 'Księgowość',
      icon: BookCopy,
      items: [{ title: 'Plan kont, dziennik', icon: BookCopy, href: '/ksiegowosc' }],
    },
    {
      id: 'v2-com',
      title: 'MiSKA i komunikacja',
      short: 'MiSKA',
      icon: Sparkles,
      items: [
        { title: 'MiSKa', icon: Sparkles, href: '/si-msk' },
        { title: 'Program polecający', icon: Gift, href: '/program-polecajacy' },
        { title: 'WhatsApp', icon: MessageSquare, href: '/whatsapp' },
        { title: 'Centrum AI', icon: Bot, href: '/ai-center' },
      ],
    },
  ]
  return { office, main, more }
}

/** Dopasowanie pozycji do bieżącej strony: dłuższy adres wygrywa, parametr w adresie pozycji musi się zgadzać. */
export function hrefScore(href: string, pathname: string, search: string): number {
  const [path, query] = href.split('?')
  const pathOk = pathname === path || (path !== '/' && pathname.startsWith(path + '/'))
  if (!pathOk) return -1
  let score = path.length * 10
  if (query) {
    const want = new URLSearchParams(query)
    const have = new URLSearchParams(search)
    for (const [k, v] of want) {
      const cur = have.get(k)
      if (cur === v) score += 5
      // Lista faktur bez zakładki w adresie = sprzedaż (domyślna zakładka)
      else if (!(cur === null && k === 'tab' && v === 'sales')) return -1
    }
  }
  return score
}

export function activeHrefIn(
  items: { href: string; also?: string[] }[],
  pathname: string,
  search: string,
): string | undefined {
  let best: string | undefined
  let bestScore = -1
  for (const it of items)
    for (const path of [it.href, ...(it.also ?? [])]) {
      const s = hrefScore(path, pathname, search)
      if (s > bestScore) {
        best = it.href
        bestScore = s
      }
    }
  return best
}

// Panel księgowej 2.0 (beta): po wejściu w firmę klienta tylko 5 głównych zakładek
// (Sprzedaż, Koszty, ZUS, Podatki, Środki trwałe), sprawy całego biura w „Panel biura”,
// rzadziej używane działy pod „Więcej”. Ekrany i adresy są te same co w panelu 1.0.
import { AtSign,
  Archive, ArrowDownLeft, ArrowUpRight, Bot, BookCopy, BookOpen, Building, Building2, Calculator, CalendarClock,
  CalendarDays, Car, CheckSquare, ClipboardList, FileBarChart, FileCheck2, FileDown, FileMinus2, FileSignature, FileSpreadsheet,
  FileStack, FileText, FolderKanban, FolderOpen, Globe, UserX, HardHat, Landmark, LayoutDashboard, LayoutGrid, ListChecks,
  Mail, MessageSquare, CircleDot, PackageCheck, PenLine, Plane, Receipt, Repeat, Scale, Send, Shield, Gift, Sparkles, Timer, Truck, Users, Users2, Warehouse,
  type LucideIcon,
  ShieldCheck,
} from 'lucide-react'
import type { AccountingScope } from '@/lib/tax-forms'
import { T as TIRES_T } from '@/lib/przechowalnia/texts'
import { T as BOOKINGS_T } from '@/lib/bookings/texts'

export type V2Item = { title: string; href: string; icon: LucideIcon; badge?: number | null }
export type V2SectionId = 'sprzedaz' | 'koszty' | 'zus' | 'podatki' | 'srodki'
export type V2Section = { id: string; title: string; short: string; icon: LucideIcon; items: V2Item[] }

/** Pięć głównych zakładek, kolejność jak u księgowej. */
export const V2_MAIN_IDS: V2SectionId[] = ['sprzedaz', 'koszty', 'zus', 'podatki', 'srodki']

export function buildPanelV2(scope: AccountingScope, messageBadge?: number | null) {
  // Ryczałt: ewidencja przychodów należy do Sprzedaży; KPiR (przychody i koszty) do Podatków
  const ewidencjaInSales = !scope.known || scope.ryczalt
  // Pełne napisy (nie z szablonu), żeby katalog tłumaczeń je znalazł
  const incomeTitle = scope.known && scope.cit
    ? (scope.vat ? 'CIT i VAT za miesiąc' : 'CIT za miesiąc')
    : scope.known && scope.ryczalt
    ? (scope.vat ? 'Ryczałt i VAT za miesiąc' : 'Ryczałt za miesiąc')
    : scope.known && scope.kpir
    ? (scope.vat ? 'PIT (KPiR) i VAT za miesiąc' : 'PIT (KPiR) za miesiąc')
    : scope.vat ? 'Podatek i VAT za miesiąc' : 'Podatek za miesiąc'
  const kpirTitle = !scope.known ? 'Ewidencja przychodów / KPiR' : scope.ryczalt ? 'Ewidencja przychodów' : 'KPiR i zaliczki PIT'

  const office: V2Item[] = [
    { title: 'Panel księgowej', icon: LayoutDashboard, href: '/' },
    { title: 'Moi klienci', icon: Building2, href: '/companies' },
    { title: 'Tablica statusów', icon: LayoutGrid, href: '/companies/statusy' },
    { title: 'ZUS klientów', icon: Shield, href: '/companies/zus' },
    { title: 'Czas pracy i rentowność', icon: Timer, href: '/companies/czas-pracy' },
    { title: 'Kalendarz terminów', icon: CalendarClock, href: '/kalendarz' },
    { title: 'Składki i podatki klientów', icon: Send, href: '/tax-obligations/klienci' },
    // Dokumenty wszystkich klientów (nie tylko firmy wybranej w „Pracujesz w firmie”)
    { title: 'Wszystkie dokumenty', icon: Archive, href: '/all-documents?scope=mine' },
    // Faktury biura dla klientów i faktury cykliczne za obsługę (wystawca: firma biura) – /biuro/faktury
    { title: 'Fakturowanie biura', icon: Receipt, href: '/biuro/faktury' },
    // AML (фінмоніторинг) бюро: картки клієнтів, готівкові операції, реєстр повідомлень, правила і навчання – /biuro/aml
    { title: 'AML (pranie pieniędzy)', icon: ShieldCheck, href: '/biuro/aml' },
    { title: 'Protokoły przekazania dokumentów', icon: ClipboardList, href: '/companies/protokoly-przekazania' },
    { title: 'Wiadomości', icon: Mail, href: '/messages', badge: messageBadge },
    // Poczta: własne firmowe skrzynki e-mail osoby (IMAP/SMTP, Microsoft 365)
    { title: 'Poczta', icon: AtSign, href: '/poczta' },
    // Analiza plików Excel/CSV poleceniem do MiSKI (porównaj, zsumuj, podziel, PDF) – /analiza-plikow
    { title: 'Analiza plików Excel', icon: FileSpreadsheet, href: '/analiza-plikow' },
  ]

  const main: V2Section[] = [
    {
      id: 'sprzedaz', title: 'Przychody / Sprzedaż', short: 'Sprzedaż', icon: ArrowUpRight,
      items: [
        { title: 'Wystawione faktury', icon: FileText, href: '/invoices?tab=sales' },
        { title: 'Wystaw fakturę', icon: PenLine, href: '/invoices/new' },
        { title: 'Kontrahenci', icon: Users, href: '/invoices/contractors' },
        ...(ewidencjaInSales ? [{ title: kpirTitle, icon: BookOpen, href: '/ksiegi' }] : []),
        { title: 'Faktury cykliczne', icon: Repeat, href: '/invoices/recurring' },
        { title: 'Oferty', icon: FileSignature, href: '/invoices/offers' },
        { title: 'Видаткові накладні', icon: Truck, href: '/invoices/wz' },
        { title: TIRES_T.module, icon: CircleDot, href: '/przechowalnia' },
        { title: BOOKINGS_T.module, icon: CalendarClock, href: '/wizyty' },
        { title: 'Cennik usług i produktów', icon: ListChecks, href: '/invoices/price-list' },
        { title: 'Projekty', icon: FolderKanban, href: '/invoices/projects' },
        { title: 'Pracownicy na budowach', icon: HardHat, href: '/invoices/projects/pracownicy' },
        { title: 'Magazyn', icon: Warehouse, href: '/invoices/warehouse' },
        { title: 'Rozrachunki i windykacja', icon: Scale, href: '/ksiegowosc/rozrachunki' },
        { title: 'Noty obciążeniowe i uznaniowe', icon: FileMinus2, href: '/invoices/noty' },
      ],
    },
    {
      id: 'koszty', title: 'Koszty', short: 'Koszty', icon: ArrowDownLeft,
      items: [
        { title: 'Faktury zakupowe', icon: FileText, href: '/invoices?tab=purchases' },
        { title: 'Faktury z KSeF', icon: FileDown, href: '/ksef' },
        { title: 'Zdjęcia i dokumenty', icon: FolderOpen, href: '/client/documents' },
        { title: 'Do zatwierdzenia', icon: CheckSquare, href: '/approvals' },
        { title: 'Dodaj koszt ręcznie', icon: PenLine, href: '/invoices/cost' },
        { title: 'Накладні від постачальників', icon: PackageCheck, href: '/invoices/wz-od-dostawcow' },
        { title: 'Wyciągi bankowe', icon: Landmark, href: '/invoices/bank' },
      ],
    },
    {
      id: 'zus', title: 'ZUS', short: 'ZUS', icon: Shield,
      items: [
        // ZUS właściciela: tylko firmy na PIT (spółka CIT płaci ZUS za pracowników w Płacach)
        ...(scope.pit ? [{ title: 'Składki ZUS za miesiąc', icon: Calculator, href: '/rozliczenie?sekcja=zus' }] : []),
        { title: 'Do zapłaty i wysyłka klientowi', icon: Receipt, href: '/tax-obligations' },
        { title: 'Dokumenty i wpłaty ZUS', icon: FolderOpen, href: '/client/taxes' },
        { title: 'Płace (składki pracowników)', icon: Users2, href: '/hr/payroll' },
        { title: 'Deklaracje PIT-11, PIT-4R', icon: FileStack, href: '/hr/deklaracje' },
      ],
    },
    {
      id: 'podatki', title: 'Podatki', short: 'Podatki', icon: Calculator,
      items: [
        { title: incomeTitle, icon: Calculator, href: '/rozliczenie' },
        { title: 'Rejestry VAT i JPK', icon: FileSpreadsheet, href: '/invoices/vat' },
        ...(!ewidencjaInSales ? [{ title: kpirTitle, icon: BookOpen, href: '/ksiegi' }] : []),
        { title: 'VAT-UE, VAT-27, złe długi', icon: FileCheck2, href: '/invoices/vat/informacje' },
        { title: 'Roczne PIT', icon: FileSignature, href: '/pit-roczne' },
        { title: scope.known && !scope.cit ? 'Sprawozdania i zamknięcie roku' : 'Sprawozdania, CIT, zamknięcie roku', icon: FileBarChart, href: '/ksiegowosc/sprawozdania' },
      ],
    },
    {
      id: 'srodki', title: 'Środki trwałe i wyposażenie', short: 'Środki', icon: Building,
      items: [
        { title: 'Środki trwałe i wyposażenie', icon: Building, href: '/ksiegi/srodki-trwale' },
        { title: 'Pojazdy', icon: Car, href: '/client/vehicles' },
        { title: 'Leasingi', icon: FileSignature, href: '/client/leases' },
      ],
    },
  ]

  const more: V2Section[] = [
    {
      id: 'v2-docs', title: 'Dokumenty', short: 'Dokumenty', icon: FolderOpen,
      items: [
        { title: 'Umowy firmy', icon: FileSignature, href: '/client/contracts' },
        { title: 'Checklisty JDG', icon: ClipboardList, href: '/checklists' },
      ],
    },
    {
      id: 'v2-hr', title: 'Kadry i płace', short: 'Kadry', icon: Users2,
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
      id: 'v2-books', title: 'Pełna księgowość', short: 'Księgowość', icon: BookCopy,
      items: [{ title: 'Plan kont, dziennik', icon: BookCopy, href: '/ksiegowosc' }],
    },
    {
      id: 'v2-com', title: 'MiSKA i komunikacja', short: 'MiSKA', icon: Sparkles,
      items: [
        { title: 'MiSKA', icon: Sparkles, href: '/si-msk' },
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

export function activeHrefIn(items: { href: string }[], pathname: string, search: string): string | undefined {
  let best: string | undefined
  let bestScore = -1
  for (const it of items) {
    const s = hrefScore(it.href, pathname, search)
    if (s > bestScore) {
      best = it.href
      bestScore = s
    }
  }
  return best
}

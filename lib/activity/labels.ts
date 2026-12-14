import { T as TIRES_T } from '@/lib/przechowalnia/texts'
import { T as BOOKINGS_T } from '@/lib/bookings/texts'
/** Polskie nazwy paneli do statystyk aktywności (adres → nazwa z menu). */
const TIRES = TIRES_T.module

const LABELS: Record<string, string> = {
  '/': 'Pulpit / Panel księgowej',
  '/activity': 'Historia działań',
  '/ai-center': 'Centrum AI',
  '/ai-center/:id': 'Centrum AI: rozmowa',
  '/ai-center/approval-queue': 'Centrum AI: do zatwierdzenia',
  '/all-documents': 'Wszystkie dokumenty',
  '/approvals': 'Do zatwierdzenia',
  '/archive': 'Archiwum',
  '/checklists': 'Checklisty JDG',
  '/client': 'Panel klienta',
  '/client/checklist': 'Checklista',
  '/client/documents': 'Moje dokumenty',
  '/client/help': 'Pomoc',
  '/client/insurance': 'Moje polisy',
  '/client/invoices': 'Faktury (klient)',
  '/client/my-accountants': 'Dostępy firmy',
  '/client/my-companies': 'Moje firmy',
  '/client/notifications': 'Powiadomienia',
  '/client/reports': 'Zestawienia',
  '/client/settlements': 'Rozliczenia',
  '/client/taxes': 'Podatki i ZUS',
  '/client/vehicles': 'Pojazdy',
  '/client/vehicles/:id': 'Pojazd',
  '/companies': 'Firmy / Moi klienci',
  '/companies/:id': 'Karta firmy',
  '/documents': 'Dokumenty',
  '/documents/:id': 'Dokument',
  '/finance': 'Finanse',
  '/help': 'Pomoc',
  '/hr': 'HR i Kadry',
  '/hr/absences': 'Nieobecności',
  '/hr/attendance': 'Listy obecności i rachunki',
  '/hr/contracts': 'Umowy pracowników',
  '/hr/deadlines': 'Terminy kadrowe',
  '/hr/deklaracje': 'Deklaracje PIT-11, PIT-4R',
  '/hr/documents': 'Dokumenty kadrowe',
  '/hr/dokumentacja': 'Dokumentacja BHP i badania',
  '/hr/te-same-osoby': 'Te same osoby: Kadry i faktury',
  '/hr/employees': 'Pracownicy',
  '/hr/employees/:id': 'Karta pracownika',
  '/hr/employees/new': 'Nowy pracownik',
  '/hr/payroll': 'Płace',
  '/hr/payroll/:id': 'Lista płac',
  '/hr/payroll/calculator': 'Kalkulator płac',
  '/hr/timesheets': 'Ewidencja czasu pracy',
  '/insurance': 'Ubezpieczenia',
  '/integrations': 'Integracje',
  '/integrations/ksef': 'Integracja KSeF',
  '/integrations/bank': 'Rachunki bankowe',
  '/invoices': 'Faktury',
  '/invoices/:id': 'Faktura',
  '/invoices/bank': 'Wyciągi bankowe',
  '/invoices/bank/accounts': 'Rachunki firmy',
  '/invoices/contractors': 'Kontrahenci',
  '/invoices/contractors/:id': 'Karta kontrahenta',
  '/invoices/cost': 'Faktury kosztowe',
  '/invoices/import': 'Import faktur',
  '/invoices/kontrola-numeracji': 'Kontrola numeracji faktur',
  '/invoices/new': 'Nowa faktura',
  '/invoices/products': 'Produkty i usługi (dawne)',
  '/invoices/price-list': 'Cennik usług i produktów',
  '/invoices/offers': 'Oferty',
  '/invoices/noty': 'Noty obciążeniowe i uznaniowe',
  '/invoices/wz-od-dostawcow': 'Накладні від постачальників',
  '/hr/delegacje': 'Delegacje',
  '/hr/delegowanie': 'Delegowanie za granicę (A1)',
  '/hr/zaswiadczenia': 'Zaświadczenia o zatrudnieniu',
  '/hr/stanowiska': 'Stanowiska i jawność płac',
  '/hr/ppk-autozapis': 'Autozapis do PPK 2027',
  '/companies/protokoly-przekazania': 'Protokoły przekazania dokumentów',
  '/invoices/offers/new': 'Nowa oferta',
  '/invoices/offers/:id': 'Oferta',
  '/invoices/offers/:id/druk': 'Wydruk oferty',
  '/invoices/wz': 'Видаткові накладні',
  '/przechowalnia': TIRES,
  '/wizyty': BOOKINGS_T.module,
  '/przechowalnia/klienci': TIRES,
  '/przechowalnia/klienci/:id': TIRES,
  '/przechowalnia/komplety/nowy': TIRES,
  '/przechowalnia/komplety/:id': TIRES,
  '/przechowalnia/komplety/:id/druk': TIRES,
  '/przechowalnia/magazyn': TIRES,
  '/przechowalnia/rozliczenia': TIRES,
  '/przechowalnia/kalendarz': TIRES,
  '/przechowalnia/ustawienia': TIRES,
  '/invoices/wz/:id': 'Видаткові накладні',
  '/invoices/wz/:id/druk': 'Видаткові накладні',
  '/invoices/warehouse/products': 'Towary magazynowe',
  '/invoices/projects': 'Projekty',
  '/invoices/projects/:id': 'Karta projektu',
  '/invoices/recurring': 'Faktury cykliczne',
  '/invoices/sales': 'Sprzedaż',
  '/invoices/sales/:id': 'Faktura sprzedaży',
  '/invoices/sales/:id/edit': 'Edycja faktury',
  '/invoices/settings': 'Ustawienia faktur',
  '/invoices/vat': 'Rejestry VAT i JPK',
  '/invoices/vat/informacje': 'VAT-UE, VAT-27, złe długi',
  '/invoices/warehouse': 'Magazyn',
  '/kalendarz': 'Kalendarz terminów',
  '/ksef': 'Faktury z KSeF',
  '/ksef/:id': 'Faktura z KSeF',
  '/ksiegi': 'Księga przychodów i rozchodów',
  '/ksiegi/srodki-trwale': 'Środki trwałe i wyposażenie',
  '/ksiegowosc': 'Pełna księgowość',
  '/ksiegowosc/rozrachunki': 'Rozrachunki i windykacja',
  '/ksiegowosc/sprawozdania': 'Sprawozdania i zamknięcie roku',
  '/messages': 'Wiadomości',
  '/poczta': 'Poczta',
  '/missing': 'Brakujące dokumenty',
  '/monthly-settlement': 'Rozliczenie miesięczne',
  '/my-link': 'Mój link polecający',
  '/pit-roczne': 'Roczne PIT',
  '/rozliczenie': 'Rozliczenie miesiąca',
  '/settings': 'Ustawienia firmy',
  '/settings/accounting-profile': 'Profil księgowy',
  '/settings/invoices': 'Ustawienia faktur',
  '/settings/password': 'Zmiana hasła',
  '/settings/phones': 'Numery telefonów',
  '/settings/program': 'Ustawienia programu',
  '/settings/whatsapp': 'Integracja WhatsApp',
  '/si-msk': 'MiSKA',
  '/wiadomosci-glosowe': 'Wiadomości głosowe',
  '/tax-obligations': 'Zobowiązania podatkowe',
  '/tax-obligations/klienci': 'Składki i podatki klientów',
  '/companies/statusy': 'Tablica statusów klientów',
  '/companies/czas-pracy': 'Czas pracy i rentowność klientów',
  '/companies/zus': 'ZUS klientów',
  '/taxes': 'Podatki',
  '/users': 'Użytkownicy i uprawnienia',
  '/whatsapp': 'WhatsApp',
}

export function activityPathLabel(path: string): string {
  return LABELS[path] ?? path
}

/** Panele z menu klienta (firmy) i z menu księgowej – do listy „co jest używane, a co nie”. */
const CLIENT_MENU = [
  '/client', '/client/reports', '/messages', '/si-msk',
  '/invoices', '/invoices/recurring', '/invoices/projects', '/invoices/offers', '/invoices/price-list', '/invoices/warehouse',
  '/client/documents', '/invoices/bank', '/invoices/bank/accounts', '/client/taxes', '/invoices/vat',
  '/client/my-accountants', '/hr', '/hr/contracts', '/hr/documents', '/client/insurance', '/client/vehicles',
]
const ACCOUNTANT_MENU = [
  '/', '/companies', '/kalendarz', '/rozliczenie', '/ksef', '/messages', '/client/documents', '/all-documents',
  '/approvals', '/checklists', '/invoices', '/invoices/projects', '/invoices/bank', '/invoices/vat',
  '/invoices/vat/informacje', '/tax-obligations', '/ksiegi', '/ksiegi/srodki-trwale', '/pit-roczne', '/ksiegowosc',
  '/ksiegowosc/rozrachunki', '/ksiegowosc/sprawozdania', '/whatsapp', '/ai-center',
  '/si-msk', '/hr', '/hr/employees', '/hr/contracts', '/hr/attendance', '/hr/absences', '/hr/payroll',
  '/hr/deklaracje', '/hr/documents',
]
const SETTINGS_MENU = ['/users', '/settings/phones', '/integrations', '/archive', '/activity', '/settings/whatsapp', '/settings']

export type PanelGroup = 'client' | 'accountant' | 'settings' | 'other'

export const PANEL_GROUP_LABEL: Record<PanelGroup, string> = {
  client: 'Menu klienta (firmy)',
  accountant: 'Tylko w menu księgowej',
  settings: 'Ustawienia i administracja',
  other: 'Pozostałe strony (szczegóły, formularze)',
}

export function panelGroup(path: string): PanelGroup {
  if (CLIENT_MENU.includes(path)) return 'client'
  if (ACCOUNTANT_MENU.includes(path)) return 'accountant'
  if (SETTINGS_MENU.includes(path)) return 'settings'
  return 'other'
}

/** Wszystkie znane panele (menu + strony z nazwą), w kolejności menu. */
export function knownPanels(): string[] {
  return [...new Set([...CLIENT_MENU, ...ACCOUNTANT_MENU, ...SETTINGS_MENU, ...Object.keys(LABELS)])]
}

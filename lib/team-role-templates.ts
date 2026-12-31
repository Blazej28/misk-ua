/**
 * Gotowe szablony własnych ról wg branży firmy (Dostępy firmy → „Role w firmie” → „Gotowe szablony”).
 * Szablon to tylko propozycja: po kliknięciu otwiera się zwykłe okno nowej roli (albo „Dodaj wszystkie”
 * tworzy role przez POST /api/team/roles), więc zapis przechodzi te same sprawdzenia co rola wpisana ręcznie
 * (cleanCustomRoleInput, grantError). Rola z szablonu działa jak każda własna rola: osoba dostaje zwykłą
 * rolę bazową i uprawnienia, a dostęp egzekwuje serwer (lib/auth/company-access.ts).
 *
 * Zasada: najmniejszy potrzebny dostęp. Żaden szablon nie daje zarządzania zespołem, salda konta, Zestawień
 * ani roli Administratora – to Właściciel dokłada ręcznie.
 */
import { INDUSTRIES, isIndustry, type IndustryKey } from '@/lib/onboarding/rules'
import type { ModuleLevel, Permission } from '@/lib/team'
import type { ModuleKey } from '@/lib/modules'
import type { CustomRoleBase } from '@/lib/team-roles'

export interface RoleTemplate {
  key: string
  name: string
  description: string
  base_role: Exclude<CustomRoleBase, 'company_admin'>
  permissions: Permission[]
  modules?: Partial<Record<ModuleKey, ModuleLevel>>
}

/** Szablony wspólne dla każdej branży. */
const KADROWA: RoleTemplate = {
  key: 'kadrowa',
  name: 'Kadrowa',
  description: 'Kadry i płace: pracownicy, umowy, obecności, urlopy, BHP, listy płac; godziny z budów',
  base_role: 'hr',
  permissions: ['hr', 'site_workers'],
}
const ASYSTENT: RoleTemplate = {
  key: 'asystent',
  name: 'Asystent',
  description: 'Dodaje faktury kosztowe i dokumenty, przegląda faktury sprzedaży; bez podatków i banku',
  base_role: 'invoicer',
  permissions: ['documents'],
  modules: { offers: 'view', projects: 'view' },
}
const BIURO: RoleTemplate = {
  key: 'biuro',
  name: 'Biuro',
  description: 'Wystawia faktury, oferty i WZ, dodaje dokumenty kosztowe, KSeF; bez podatków, banku i kadr',
  base_role: 'invoicer',
  permissions: ['invoices', 'documents', 'ksef'],
}
const PRACOWNIK: RoleTemplate = {
  key: 'pracownik',
  name: 'Pracownik',
  description: 'Dodaje paragony i faktury kosztowe; widzi tylko to, co sam dodał',
  base_role: 'employee',
  permissions: ['documents'],
}
const UCZEN: RoleTemplate = {
  key: 'uczen',
  name: 'Uczeń / praktykant',
  description: 'Dodaje zdjęcia paragonów i dokumentów; widzi tylko to, co sam dodał',
  base_role: 'employee',
  permissions: ['documents'],
}
const KASJER: RoleTemplate = {
  key: 'kasjer',
  name: 'Kasjer',
  description: 'Dodaje raporty z kasy fiskalnej i paragony; widzi tylko to, co sam dodał',
  base_role: 'employee',
  permissions: ['documents', 'cash_reports'],
}
const MAGAZYNIER: RoleTemplate = {
  key: 'magazynier',
  name: 'Magazynier',
  description: 'Magazyn, WZ, przesyłki; podgląd zamówień zakupu',
  base_role: 'invoicer',
  permissions: [],
  modules: { warehouse: 'full', wz: 'full', purchase_orders: 'view' },
}

const KIEROWNIK: RoleTemplate = {
  key: 'kierownik',
  name: 'Kierownik',
  description:
    'Prowadzi bieżącą pracę: faktury, oferty, projekty, dokumenty kosztowe, KSeF, pojazdy; bez banku, podatków i kadr',
  base_role: 'invoicer',
  permissions: ['invoices', 'documents', 'ksef', 'fleet', 'protocols'],
}

/** Osoba, która pracuje tylko w agencji pracy: nie widzi niczego innego z firmy (isAgencyOnly w lib/team.ts). */
export const AGENCJA_PRACY: RoleTemplate = {
  key: 'agencja_pracy',
  name: 'Tylko agencja pracy',
  description: 'Kandydaci, projekty, pracownicy i dokumenty agencji; nie widzi faktur, kosztów ani reszty firmy',
  base_role: 'invoicer',
  permissions: [],
  modules: { work_agency: 'full' },
}

const SPECIFIC: Record<IndustryKey, RoleTemplate[]> = {
  budownictwo: [
    {
      key: 'brygadzista',
      name: 'Brygadzista',
      description: 'Godziny i zdjęcia z budowy, dziennik budowy, protokoły odbioru; podgląd projektów i magazynu',
      base_role: 'invoicer',
      permissions: ['site_workers', 'protocols'],
      modules: { projects: 'view', warehouse: 'view' },
    },
    {
      key: 'kierownik_robot',
      name: 'Kierownik robót',
      description: 'Projekty, budżety, protokoły odbioru, magazyn budowy i narzędzia; pracownicy na budowach',
      base_role: 'invoicer',
      permissions: ['site_workers', 'protocols', 'documents'],
      modules: {
        projects: 'full',
        site_protocols: 'full',
        warehouse: 'full',
        offers: 'view',
        purchase_orders: 'full',
      },
    },
    { ...UCZEN, description: 'Uczeń na budowie: dodaje zdjęcia paragonów; widzi tylko to, co sam dodał' },
  ],
  motoryzacja: [
    {
      key: 'mechanik',
      name: 'Mechanik',
      description: 'Przechowalnia opon, podgląd wizyt i magazynu części',
      base_role: 'invoicer',
      permissions: [],
      modules: { tire_storage: 'full', bookings: 'view', warehouse: 'view', product_cards: 'view' },
    },
    {
      key: 'serwisant',
      name: 'Serwisant',
      description: 'Wizyty, karty produktów (numery seryjne), reklamacje; podgląd magazynu',
      base_role: 'invoicer',
      permissions: [],
      modules: { bookings: 'full', product_cards: 'full', nonconformities: 'full', warehouse: 'view' },
    },
    {
      key: 'recepcja',
      name: 'Recepcja',
      description: 'Wizyty klientów, przechowalnia opon, faktury i paragony dla klientów',
      base_role: 'invoicer',
      permissions: ['invoices', 'ksef'],
      modules: { bookings: 'full', tire_storage: 'full' },
    },
    UCZEN,
  ],
  uroda: [
    {
      key: 'recepcja',
      name: 'Recepcja',
      description: 'Wizyty i rezerwacje klientów, faktury dla klientów',
      base_role: 'invoicer',
      permissions: ['invoices', 'ksef'],
      modules: { bookings: 'full' },
    },
    {
      key: 'specjalista',
      name: 'Stylista / kosmetyczka',
      description: 'Podgląd kalendarza wizyt i magazynu kosmetyków',
      base_role: 'invoicer',
      permissions: [],
      modules: { bookings: 'view', warehouse: 'view' },
    },
    KASJER,
    UCZEN,
  ],
  handel: [
    MAGAZYNIER,
    { ...KASJER, name: 'Sprzedawca / kasjer' },
    {
      key: 'serwisant',
      name: 'Serwisant',
      description: 'Reklamacje i karty produktów (numery seryjne); podgląd magazynu',
      base_role: 'invoicer',
      permissions: [],
      modules: { nonconformities: 'full', product_cards: 'full', warehouse: 'view' },
    },
  ],
  produkcja: [
    {
      key: 'kierownik_produkcji',
      name: 'Kierownik produkcji',
      description: 'Karty produktów, niezgodności, magazyn i zamówienia zakupu',
      base_role: 'invoicer',
      permissions: [],
      modules: { product_cards: 'full', nonconformities: 'full', warehouse: 'full', purchase_orders: 'full' },
    },
    {
      key: 'kontrola_jakosci',
      name: 'Kontrola jakości',
      description: 'Niezgodności i reklamacje; podgląd kart produktów',
      base_role: 'invoicer',
      permissions: [],
      modules: { nonconformities: 'full', product_cards: 'view' },
    },
    MAGAZYNIER,
    {
      key: 'serwisant',
      name: 'Serwisant',
      description: 'Karty produktów (numery seryjne), reklamacje; narzędzia',
      base_role: 'invoicer',
      permissions: [],
      modules: { product_cards: 'full', nonconformities: 'full' },
    },
  ],
  transport: [
    {
      key: 'dyspozytor',
      name: 'Dyspozytor',
      description: 'Przesyłki i kurierzy, pojazdy i polisy, faktury za przewozy',
      base_role: 'invoicer',
      permissions: ['invoices', 'ksef', 'fleet'],
      modules: {},
    },
    {
      key: 'kierowca',
      name: 'Kierowca',
      description: 'Dodaje paragony za paliwo, myjnię i opłaty; widzi tylko to, co sam dodał',
      base_role: 'employee',
      permissions: ['documents'],
    },
    {
      key: 'mechanik',
      name: 'Mechanik floty',
      description: 'Pojazdy, polisy i leasingi; narzędzia',
      base_role: 'invoicer',
      permissions: ['fleet'],
      modules: {},
    },
  ],
  gastronomia: [
    {
      key: 'kierownik_zmiany',
      name: 'Kierownik zmiany',
      description: 'Rezerwacje, magazyn, dokumenty kosztowe od dostawców',
      base_role: 'invoicer',
      permissions: ['documents'],
      modules: { bookings: 'full', warehouse: 'full' },
    },
    {
      key: 'kucharz',
      name: 'Kucharz / magazyn',
      description: 'Magazyn produktów; podgląd zamówień zakupu',
      base_role: 'invoicer',
      permissions: [],
      modules: { warehouse: 'full', purchase_orders: 'view' },
    },
    { ...KASJER, name: 'Kelner / kasjer' },
  ],
  it: [
    {
      key: 'kierownik_projektu',
      name: 'Kierownik projektu',
      description: 'Projekty, budżety i oferty; podgląd faktur cyklicznych',
      base_role: 'invoicer',
      permissions: [],
      modules: { projects: 'full', offers: 'full', recurring: 'view' },
    },
    {
      key: 'specjalista',
      name: 'Specjalista',
      description: 'Dodaje faktury kosztowe i paragony; widzi tylko to, co sam dodał',
      base_role: 'employee',
      permissions: ['documents'],
    },
  ],
  uslugi: [
    {
      key: 'serwisant',
      name: 'Serwisant',
      description: 'Wizyty klientów, karty produktów, reklamacje, narzędzia',
      base_role: 'invoicer',
      permissions: [],
      modules: { bookings: 'full', product_cards: 'full', nonconformities: 'full' },
    },
    {
      key: 'recepcja',
      name: 'Recepcja',
      description: 'Wizyty i rezerwacje klientów, faktury dla klientów',
      base_role: 'invoicer',
      permissions: ['invoices', 'ksef'],
      modules: { bookings: 'full' },
    },
    UCZEN,
  ],
}

/**
 * Szablony dla branży (ok. 8–10): najpierw branżowe, potem wspólne (Kierownik – gdy branża nie ma własnego
 * kierownika, Biuro, Asystent, Magazynier, Kadrowa, Uczeń, Pracownik), bez dubli nazw.
 */
export function roleTemplatesFor(industry: IndustryKey, opts: { agency?: boolean } = {}): RoleTemplate[] {
  const specific = SPECIFIC[industry]
  const hasManager = specific.some(t => t.name.toLowerCase().startsWith('kierownik'))
  const common = [...(hasManager ? [] : [KIEROWNIK]), BIURO, ASYSTENT, MAGAZYNIER, KADROWA, UCZEN, PRACOWNIK]
  const out: RoleTemplate[] = []
  // Firma z włączonym modułem „Agencja pracy” dostaje też rolę dla osób tylko od agencji
  for (const t of [...(opts.agency ? [AGENCJA_PRACY] : []), ...specific, ...common])
    if (!out.some(x => x.name.toLowerCase() === t.name.toLowerCase())) out.push(t)
  return out
}

export const TEMPLATE_INDUSTRIES = Object.entries(INDUSTRIES).map(([key, label]) => ({
  key: key as IndustryKey,
  label,
}))

export function templateIndustry(v: unknown): IndustryKey {
  return isIndustry(v) ? v : 'uslugi'
}

/** Wpisy access szablonu (uprawnienia + module:<klucz>:<poziom>) do POST /api/team/roles. */
export function templateAccess(t: RoleTemplate): string[] {
  const mods = t.base_role === 'employee' ? [] : Object.entries(t.modules ?? {}).map(([k, l]) => `module:${k}:${l}`)
  return [...t.permissions, ...mods]
}

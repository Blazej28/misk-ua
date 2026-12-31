import type { UaTaxProfile } from '@/lib/country/ua/calendar'
import { UA_DEMO_DATA } from '@/lib/country/ua/demo-data'
import type { DemoCompanyKind } from './kinds'
import { nipCheckDigit } from '@/lib/country/pl/identifiers'

export interface DemoContract {
  title: string
  category: 'lease' | 'client' | 'supplier' | 'own' | 'other'
  utility?: 'power' | 'water' | 'gas' | 'heating' | 'waste' | 'phone' | 'internet' | 'insurance' | 'other'
  party: DemoParty
  number: string
  startDaysAgo: number
  /** Ile dni do końca umowy (brak = bezterminowa) */
  endInDays?: number
  amount?: number
  period?: 'once' | 'month' | 'quarter' | 'year'
  notes?: string
}

export interface DemoProductUnit {
  serial: string
  product: string
  project?: number
  buyer?: DemoParty
  orderRef?: string
  status: 'in_production' | 'quality_check' | 'ready' | 'shipped' | 'in_service' | 'scrapped'
  producedDaysAgo?: number
  shippedDaysAgo?: number
  warrantyMonths?: number
  params: [string, string][]
  /** materiał: nazwa, partia, świadectwo, dostawca, ilość, indeks faktury zakupu w purchases */
  materials: { name: string; batch: string; cert: string; supplier: DemoParty; qty: string; purchase?: number }[]
  /** etap/kontrola: rodzaj, nazwa, kto, ile dni temu (brak = jeszcze nie), wynik, dokument */
  steps: {
    kind: 'step' | 'check'
    name: string
    person?: string
    daysAgo?: number
    result?: 'ok' | 'not_ok'
    doc?: string
  }[]
}

export interface DemoPurchaseOrder {
  supplier: DemoParty
  daysAgo: number
  status: 'draft' | 'to_approve' | 'approved' | 'rejected' | 'ordered' | 'delivered' | 'closed'
  lines: { name: string; qty: number; unit: string; price: number }[]
  project?: number
  costCenter?: string
  requestedBy: string
  approvedBy?: string
  neededInDays?: number
  requiredDocs?: string
  /** indeks faktury zakupu w purchases */
  invoice?: number
  /** indeks WZ od dostawcy w deliveryNotes */
  note?: number
  rejectReason?: string
}

export interface DemoNonconformity {
  kind: 'internal' | 'supplier' | 'customer' | 'transport'
  title: string
  description: string
  daysAgo: number
  unit?: string
  order?: number
  project?: number
  party?: string
  severity: 'low' | 'medium' | 'high'
  detectedBy: string
  rootCause?: string
  correction?: string
  action?: string
  responsible?: string
  dueInDays?: number
  cost?: number
  status: 'open' | 'in_progress' | 'to_verify' | 'closed'
}

/** Stawki w danych demo: polskie i ukraińskie (20/14/7/0, „bez” = без ПДВ). */
export type DemoVat = '23' | '8' | '5' | 'zw' | '20' | '14' | '7' | '0' | 'bez'

/**
 * Fikcyjne dane dem. Wszystko jest wymyślone: nazwy firm i osób, adresy, kwoty.
 * NIP-y zaczynają się od 000 (taki urząd skarbowy nie istnieje), więc żaden nie należy do prawdziwej firmy,
 * a adresy e-mail są w domenie example.com (zarezerwowanej do przykładów).
 */

export interface DemoParty {
  name: string
  nip?: string | null
  street?: string
  postal?: string
  city?: string
  email?: string | null
  phone?: string | null
}

export interface DemoLine {
  name: string
  unit: string
  qty: number
  price: number // netto
  vat: DemoVat
}

export interface DemoSale {
  daysAgo: number
  buyer: DemoParty | null // null = osoba prywatna bez NIP
  buyerPerson?: string
  lines: DemoLine[]
  project?: number
  paid: 'paid' | 'unpaid' | 'partial'
  method?: 'transfer' | 'cash' | 'card'
  dueDays?: number
  draft?: boolean
  recurringTemplate?: boolean
}

export interface DemoPurchase {
  daysAgo: number
  seller: DemoParty
  title: string
  net: number
  vat: DemoVat
  category: string
  project?: number
  paid: boolean
  review?: 'accepted' | 'new'
  dueDays?: number
}

export interface DemoProject {
  name: string
  buyer: DemoParty
  contract: string
  startDaysAgo: number
  endInDays: number
  retention: number
  status: 'active' | 'finished'
}

export interface DemoProduct {
  name: string
  kind: 'product' | 'service'
  unit: string
  price: number
  vat: DemoVat
  category: string
  description?: string
  /** stan w magazynie (dla towarów) */
  stock?: number
  minStock?: number
  purchasePrice?: number
}

export interface DemoOffer {
  daysAgo: number
  title: string
  status: 'draft' | 'sent' | 'accepted' | 'rejected'
  buyer: DemoParty
  lines: DemoLine[]
  notes?: string
  vehicle?: DemoVehicleInfo
  project?: number
}

export interface DemoVehicleInfo {
  registration: string
  vin: string
  make: string
  model: string
  year?: number
  color?: string
  mileage?: number
}

export interface DemoProtocol {
  offerIndex: number
  daysAgo: number
  works: { name: string; done: boolean; note?: string }[]
  photos: { url: string; label: string; stage: 'before' | 'after' }[]
  notes: string
  handedOverTo: string
  status: 'draft' | 'done'
}

export interface DemoWorker {
  first: string
  last: string
  position: string
  kind: 'employment_contract' | 'civil_law'
  gross?: number // umowa o pracę
  hourly?: number // zlecenie
  startDaysAgo: number
  endInDays?: number
}

export interface DemoVehicle {
  registration: string
  make: string
  model: string
  year: number
  vin: string
  fuel: 'diesel' | 'petrol' | 'electric'
  odometer: number
  inspectionInDays: number
  driver: string
}

/** Historia pojazdów (moduł vehicle_history): auto klienta z wpisami i zdjęciami */
export interface DemoHistoryVehicle {
  plate: string
  make: string
  model: string
  year: number
  color: string
  vin?: string
  customer: DemoParty
  notes?: string
  entries: DemoHistoryEntry[]
}

export interface DemoHistoryEntry {
  daysAgo: number
  kind:
    | 'wash'
    | 'interior'
    | 'polish'
    | 'coating'
    | 'wrap'
    | 'tint'
    | 'underbody'
    | 'soundproof'
    | 'install'
    | 'repair'
    | 'inspection'
    | 'other'
  mileage?: number
  description: string
  products?: string
  price?: number
  invoice?: string
  /** gwarancja do: za ile dni (ujemne = minęła) */
  warrantyInDays?: number
  /** następna wizyta: za ile dni (ujemne = po terminie) */
  nextInDays?: number
  /** wpis z WhatsAppa: numer pracownika z vehicleHistoryWorkers */
  worker?: number
  /** pliki z public/demo (np. 'vh-mycie-przed.svg') */
  photos?: { file: string; stage: 'before' | 'after' | 'damage' | 'document' | 'other' }[]
}

export interface DemoPolicy {
  number: string
  type: 'oc_auto' | 'ac_auto' | 'oc_firm' | 'property' | 'other'
  insurer: string
  object: string
  /** Numer auta z listy vehicles (polisa auta) */
  vehicle?: number
  startDaysAgo: number
  /** Ile dni do końca (domyślnie rok od początku) */
  endInDays?: number
  premium: number
  frequency: 'annual' | 'quarterly' | 'monthly'
  agent?: string
  notes?: string
}

export interface DemoDataset {
  company: {
    name: string
    nip: string
    regon: string
    street: string
    postal: string
    city: string
    voivodeship: string
    legal_form: string
    tax_form: string
    accounting_records: string
    pkd_main: string
    email: string
    phone: string
    bank: string
    /** Właściciel ФОП – kobieta (płeć w РНОКПП) */
    ownerFemale?: boolean
    /** Stawka ryczałtu (MiSK Україна: ФОП 3 групи – 3% / 5%) */
    ryczalt_rate?: number | null
  }
  /** MiSK Україна: profil podatkowy (ФОП grupa / ТОВ, ПДВ, pracownicy). Bez niego dane są polskie. */
  ua?: UaTaxProfile
  /** Kategorie kosztów. Puste przy categoriesFromPkd (wtedy zestaw branżowy wg PKD, jak w prawdziwej nowej firmie). */
  categories: string[]
  /** Kategorie dobierane automatycznie z kodu PKD firmy (lib/invoicing/industry-categories.ts) */
  categoriesFromPkd?: boolean
  scopes?: string[]
  projects: DemoProject[]
  products: DemoProduct[]
  sales: DemoSale[]
  purchases: DemoPurchase[]
  offers: DemoOffer[]
  protocols: DemoProtocol[]
  workers: DemoWorker[]
  vehicles: DemoVehicle[]
  /** Polisy: OC firmy, majątek i polisy aut */
  policies: DemoPolicy[]
  /** Wydatki bez faktur na wyciągu (ZUS, podatki, opłaty) */
  bankExtras: { daysAgo: number; amount: number; name: string; title: string }[]
  /** Sprzedaż z kasy fiskalnej: raporty miesięczne (za poprzednie miesiące) i dobowe (bieżący miesiąc) */
  cashReports?: DemoCashReport[]
  /** Umowy firmy (Moje dokumenty → Umowy) z terminami końca */
  contracts?: DemoContract[]
  /** Produkcja: karty produktów, zamówienia zakupu, niezgodności (tylko demo firmy produkcyjnej) */
  productUnits?: DemoProductUnit[]
  purchaseOrders?: DemoPurchaseOrder[]
  deliveryNotes?: { number: string; daysAgo: number; supplier: DemoParty }[]
  nonconformities?: DemoNonconformity[]
  /** Historia pojazdów: auta klientów z wpisami i zdjęciami (tylko demo myjni) */
  vehicleHistory?: DemoHistoryVehicle[]
  /** Pracownicy bez konta, którzy wysyłają zdjęcia na WhatsAppie (numery fikcyjne +48 000…) */
  vehicleHistoryWorkers?: { name: string; phone: string }[]
}

/**
 * Raport z kasy fiskalnej w demo. monthsAgo = raport miesięczny za cały miesiąc (1 = poprzedni),
 * daysAgo = raport dobowy (tylko dni bieżącego miesiąca, żeby nie dublować raportu miesięcznego).
 */
export interface DemoCashReport {
  monthsAgo?: number
  daysAgo?: number
  receipts: number
  /** Sprzedaż brutto wg stawek */
  gross: Partial<Record<'23' | '8' | '5' | '0' | 'zw', number>>
  register?: string
}

/** NIP z prefiksem 000 i poprawną sumą kontrolną (fikcyjny, nie należy do żadnej firmy). */
export function fakeNip(seed: number): string {
  for (let k = 0; k < 50; k++) {
    const body = ('000' + String((seed * 7919 + k * 104729) % 1000000).padStart(6, '0')).slice(0, 9)
    const sum = nipCheckDigit(body)
    if (sum < 10) return body + String(sum)
  }
  return '0000000000'
}

const city = (street: string, postal: string, c: string) => ({ street, postal, city: c })

// FIRMA BUDOWLANA
const B_HURT: DemoParty = {
  name: 'Hurtownia Budowlana Cegiełka sp. z o.o.',
  nip: fakeNip(11),
  ...city('ul. Magazynowa 4', '00-950', 'Łódź'),
  email: 'faktury@cegielka.example.com',
}
const B_FARBY: DemoParty = {
  name: 'Farby i Tynki Kolorowo sp. j.',
  nip: fakeNip(12),
  ...city('ul. Malarska 18', '00-951', 'Łódź'),
}
const B_HYDRO: DemoParty = {
  name: 'Instal-Bud Usługi Hydrauliczne Piotr Wrona',
  nip: fakeNip(13),
  ...city('ul. Rurowa 7', '00-952', 'Zgierz'),
}
const B_ELEKTR: DemoParty = {
  name: 'Elektro-Montaż Kamil Iskra',
  nip: fakeNip(14),
  ...city('ul. Prądowa 2', '00-953', 'Pabianice'),
}
const B_PALIWO: DemoParty = {
  name: 'Stacja Paliw Szybki Bak sp. z o.o.',
  nip: fakeNip(15),
  ...city('al. Kierowców 100', '00-954', 'Łódź'),
}
const B_RUSZT: DemoParty = {
  name: 'Rental-Up Rusztowania na wynajem',
  nip: fakeNip(16),
  ...city('ul. Stalowa 9', '00-955', 'Łódź'),
}
const B_TEL: DemoParty = {
  name: 'Telefonia Komórkowa Demo S.A.',
  nip: fakeNip(17),
  ...city('ul. Antenowa 1', '00-956', 'Warszawa'),
}
const B_BIURO: DemoParty = {
  name: 'Biuro Rachunkowe Liczydło sp. z o.o.',
  nip: fakeNip(18),
  ...city('ul. Bilansowa 3', '00-957', 'Łódź'),
}
const B_LEASING: DemoParty = {
  name: 'Leasing Pojazdów Demo sp. z o.o.',
  nip: fakeNip(19),
  ...city('ul. Ratalna 12', '00-958', 'Warszawa'),
}
const B_WYWOZ: DemoParty = {
  name: 'Eko-Kontener Wywóz Gruzu',
  nip: fakeNip(20),
  ...city('ul. Odpadowa 5', '00-959', 'Łódź'),
}

const B_WSP: DemoParty = {
  name: 'Wspólnota Mieszkaniowa Lipowa 12',
  nip: fakeNip(21),
  ...city('ul. Lipowa 12', '00-960', 'Łódź'),
  email: 'zarzad@lipowa12.example.com',
}
const B_DEV: DemoParty = {
  name: 'Dom Pod Klonem Inwestycje sp. z o.o.',
  nip: fakeNip(22),
  ...city('ul. Klonowa 40', '00-961', 'Łódź'),
  email: 'biuro@dompodklonem.example.com',
}
const B_HALA: DemoParty = {
  name: 'Wiśniowa Logistyka sp. z o.o.',
  nip: fakeNip(23),
  ...city('ul. Przeładunkowa 8', '00-962', 'Stryków'),
  email: 'ksiegowosc@wisniowa.example.com',
}
const B_SZKOLA: DemoParty = {
  name: 'Przedszkole Niepubliczne Słoneczko',
  nip: fakeNip(24),
  ...city('ul. Wesoła 3', '00-963', 'Łódź'),
}

const budowlana: DemoDataset = {
  company: {
    name: 'Budmar Demo sp. z o.o.',
    nip: fakeNip(1),
    regon: '000000001',
    street: 'ul. Budowlanych 15',
    postal: '00-940',
    city: 'Łódź',
    voivodeship: 'łódzkie',
    legal_form: 'spolka_zoo',
    tax_form: 'cit_9',
    accounting_records: 'pelna_ksiegowosc',
    pkd_main: '43.39.Z',
    email: 'biuro@budmar-demo.example.com',
    phone: '+48 000 100 200',
    bank: 'Bank Demo S.A.',
  },
  categories: [
    'Materiały budowlane',
    'Usługi podwykonawców',
    'Paliwo',
    'Wynajem sprzętu',
    'Telefony i internet',
    'Księgowość',
    'Leasing aut',
    'Wywóz gruzu',
    'BHP',
  ],
  scopes: ['Malowanie', 'Płytki', 'Ścianki GK', 'Instalacje', 'Elewacja', 'Ocieplenie'],
  projects: [
    {
      name: 'Remont klatek schodowych – Lipowa 12',
      buyer: B_WSP,
      contract: 'U/03/2026',
      startDaysAgo: 95,
      endInDays: 25,
      retention: 5,
      status: 'active',
    },
    {
      name: 'Wykończenie lokali – Osiedle Pod Klonem, bud. B',
      buyer: B_DEV,
      contract: 'U/07/2026',
      startDaysAgo: 80,
      endInDays: 60,
      retention: 10,
      status: 'active',
    },
    {
      name: 'Docieplenie hali magazynowej – Stryków',
      buyer: B_HALA,
      contract: 'U/09/2026',
      startDaysAgo: 70,
      endInDays: -5,
      retention: 5,
      status: 'finished',
    },
  ],
  products: [
    {
      name: 'Malowanie ścian i sufitów (2 warstwy)',
      kind: 'service',
      unit: 'm²',
      price: 18,
      vat: '8',
      category: 'Malowanie',
    },
    { name: 'Gładź gipsowa', kind: 'service', unit: 'm²', price: 32, vat: '8', category: 'Malowanie' },
    { name: 'Układanie płytek ściennych', kind: 'service', unit: 'm²', price: 120, vat: '8', category: 'Płytki' },
    { name: 'Układanie płytek podłogowych', kind: 'service', unit: 'm²', price: 110, vat: '8', category: 'Płytki' },
    { name: 'Ścianka działowa z płyt GK', kind: 'service', unit: 'm²', price: 95, vat: '8', category: 'Ścianki GK' },
    {
      name: 'Ocieplenie styropianem 15 cm z tynkiem',
      kind: 'service',
      unit: 'm²',
      price: 165,
      vat: '23',
      category: 'Ocieplenie',
    },
    { name: 'Roboczogodzina ekipy', kind: 'service', unit: 'godz.', price: 75, vat: '23', category: 'Robocizna' },
    {
      name: 'Farba lateksowa biała 10 l',
      kind: 'product',
      unit: 'szt.',
      price: 189,
      vat: '23',
      category: 'Materiały',
      stock: 42,
      minStock: 10,
      purchasePrice: 128,
    },
    {
      name: 'Klej do płytek C2TE 25 kg',
      kind: 'product',
      unit: 'worek',
      price: 59,
      vat: '23',
      category: 'Materiały',
      stock: 64,
      minStock: 20,
      purchasePrice: 38,
    },
    {
      name: 'Płyta gipsowo-kartonowa 12,5 mm',
      kind: 'product',
      unit: 'szt.',
      price: 34,
      vat: '23',
      category: 'Materiały',
      stock: 120,
      minStock: 40,
      purchasePrice: 22,
    },
    {
      name: 'Profil CW 50 / 3 m',
      kind: 'product',
      unit: 'szt.',
      price: 16,
      vat: '23',
      category: 'Materiały',
      stock: 8,
      minStock: 30,
      purchasePrice: 10.5,
    },
    {
      name: 'Styropian fasadowy 15 cm',
      kind: 'product',
      unit: 'm³',
      price: 290,
      vat: '23',
      category: 'Materiały',
      stock: 14,
      minStock: 5,
      purchasePrice: 205,
    },
    {
      name: 'Gładź szpachlowa 20 kg',
      kind: 'product',
      unit: 'worek',
      price: 48,
      vat: '23',
      category: 'Materiały',
      stock: 3,
      minStock: 15,
      purchasePrice: 31,
    },
  ],
  sales: [
    // Wspólnota – faktury częściowe co miesiąc
    {
      daysAgo: 62,
      buyer: B_WSP,
      project: 0,
      paid: 'paid',
      lines: [
        { name: 'Remont klatek schodowych – etap I (klatki A, B)', unit: 'kpl.', qty: 1, price: 38500, vat: '8' },
      ],
    },
    {
      daysAgo: 32,
      buyer: B_WSP,
      project: 0,
      paid: 'paid',
      lines: [
        { name: 'Remont klatek schodowych – etap II (klatki C, D)', unit: 'kpl.', qty: 1, price: 41200, vat: '8' },
      ],
    },
    {
      daysAgo: 3,
      buyer: B_WSP,
      project: 0,
      paid: 'unpaid',
      lines: [
        {
          name: 'Remont klatek schodowych – etap III (klatka E, poręcze)',
          unit: 'kpl.',
          qty: 1,
          price: 27800,
          vat: '8',
        },
      ],
    },
    // Deweloper
    {
      daysAgo: 58,
      buyer: B_DEV,
      project: 1,
      paid: 'paid',
      lines: [
        { name: 'Ścianki działowe GK – lokale 1–6', unit: 'm²', qty: 412, price: 95, vat: '23' },
        { name: 'Gładzie i malowanie – lokale 1–6', unit: 'm²', qty: 1260, price: 48, vat: '23' },
      ],
    },
    {
      daysAgo: 28,
      buyer: B_DEV,
      project: 1,
      paid: 'partial',
      lines: [
        { name: 'Płytki w łazienkach – lokale 1–6', unit: 'm²', qty: 288, price: 120, vat: '23' },
        { name: 'Biały montaż – lokale 1–6', unit: 'kpl.', qty: 6, price: 1450, vat: '23' },
      ],
    },
    {
      daysAgo: 6,
      buyer: B_DEV,
      project: 1,
      paid: 'unpaid',
      dueDays: 30,
      lines: [{ name: 'Ścianki działowe GK – lokale 7–12', unit: 'm²', qty: 398, price: 95, vat: '23' }],
    },
    // Hala
    {
      daysAgo: 50,
      buyer: B_HALA,
      project: 2,
      paid: 'paid',
      lines: [
        {
          name: 'Docieplenie ściany północnej hali (styropian 15 cm z tynkiem)',
          unit: 'm²',
          qty: 620,
          price: 165,
          vat: '23',
        },
      ],
    },
    {
      daysAgo: 12,
      buyer: B_HALA,
      project: 2,
      paid: 'unpaid',
      dueDays: 14,
      lines: [
        { name: 'Docieplenie ścian wschodniej i zachodniej hali', unit: 'm²', qty: 540, price: 165, vat: '23' },
        { name: 'Obróbki blacharskie', unit: 'mb', qty: 120, price: 65, vat: '23' },
      ],
    },
    // Drobne zlecenia
    {
      daysAgo: 45,
      buyer: B_SZKOLA,
      paid: 'paid',
      lines: [{ name: 'Malowanie sal zabaw (3 sale)', unit: 'm²', qty: 380, price: 22, vat: '23' }],
    },
    {
      daysAgo: 21,
      buyer: null,
      buyerPerson: 'Tomasz Przykładowy',
      paid: 'paid',
      method: 'cash',
      lines: [{ name: 'Remont łazienki – płytki i biały montaż', unit: 'kpl.', qty: 1, price: 14800, vat: '8' }],
    },
    {
      daysAgo: 9,
      buyer: null,
      buyerPerson: 'Ewa Testowa',
      paid: 'paid',
      method: 'transfer',
      lines: [
        { name: 'Malowanie mieszkania 54 m²', unit: 'm²', qty: 190, price: 18, vat: '8' },
        { name: 'Gładź gipsowa', unit: 'm²', qty: 60, price: 32, vat: '8' },
      ],
    },
    {
      daysAgo: 1,
      buyer: B_SZKOLA,
      paid: 'unpaid',
      draft: true,
      lines: [{ name: 'Wymiana płytek w kuchni przedszkola', unit: 'm²', qty: 34, price: 110, vat: '23' }],
    },
  ],
  purchases: [
    {
      daysAgo: 88,
      seller: B_HURT,
      title: 'Płyty GK, profile, wkręty',
      net: 18420,
      vat: '23',
      category: 'Materiały budowlane',
      project: 1,
      paid: true,
    },
    {
      daysAgo: 75,
      seller: B_FARBY,
      title: 'Farby, grunty, gładzie',
      net: 9860,
      vat: '23',
      category: 'Materiały budowlane',
      project: 0,
      paid: true,
    },
    {
      daysAgo: 70,
      seller: B_RUSZT,
      title: 'Wynajem rusztowań – hala Stryków (30 dni)',
      net: 7200,
      vat: '23',
      category: 'Wynajem sprzętu',
      project: 2,
      paid: true,
    },
    {
      daysAgo: 66,
      seller: B_HURT,
      title: 'Styropian fasadowy, klej, siatka',
      net: 31750,
      vat: '23',
      category: 'Materiały budowlane',
      project: 2,
      paid: true,
    },
    {
      daysAgo: 60,
      seller: B_HYDRO,
      title: 'Podwykonawstwo – instalacje wod-kan, lokale 1–6',
      net: 16800,
      vat: '23',
      category: 'Usługi podwykonawców',
      project: 1,
      paid: true,
    },
    {
      daysAgo: 58,
      seller: B_PALIWO,
      title: 'Paliwo – karta flotowa',
      net: 2140.5,
      vat: '23',
      category: 'Paliwo',
      paid: true,
    },
    {
      daysAgo: 56,
      seller: B_TEL,
      title: 'Abonament telefoniczny',
      net: 389,
      vat: '23',
      category: 'Telefony i internet',
      paid: true,
    },
    {
      daysAgo: 55,
      seller: B_BIURO,
      title: 'Usługi księgowe',
      net: 1500,
      vat: '23',
      category: 'Księgowość',
      paid: true,
    },
    {
      daysAgo: 54,
      seller: B_LEASING,
      title: 'Rata leasingowa – Ford Transit',
      net: 2380,
      vat: '23',
      category: 'Leasing aut',
      paid: true,
    },
    {
      daysAgo: 44,
      seller: B_FARBY,
      title: 'Farby i grunty – klatki C, D',
      net: 7420,
      vat: '23',
      category: 'Materiały budowlane',
      project: 0,
      paid: true,
    },
    {
      daysAgo: 40,
      seller: B_RUSZT,
      title: 'Wynajem rusztowań – hala Stryków (30 dni)',
      net: 7200,
      vat: '23',
      category: 'Wynajem sprzętu',
      project: 2,
      paid: true,
    },
    {
      daysAgo: 38,
      seller: B_WYWOZ,
      title: 'Wywóz gruzu – kontener 7 m³ ×2',
      net: 1300,
      vat: '8',
      category: 'Wywóz gruzu',
      project: 0,
      paid: true,
    },
    {
      daysAgo: 33,
      seller: B_ELEKTR,
      title: 'Podwykonawstwo – instalacja elektryczna, lokale 1–6',
      net: 12400,
      vat: '23',
      category: 'Usługi podwykonawców',
      project: 1,
      paid: true,
    },
    {
      daysAgo: 29,
      seller: B_PALIWO,
      title: 'Paliwo – karta flotowa',
      net: 2380.2,
      vat: '23',
      category: 'Paliwo',
      paid: true,
    },
    {
      daysAgo: 26,
      seller: B_TEL,
      title: 'Abonament telefoniczny',
      net: 389,
      vat: '23',
      category: 'Telefony i internet',
      paid: true,
    },
    {
      daysAgo: 25,
      seller: B_BIURO,
      title: 'Usługi księgowe',
      net: 1500,
      vat: '23',
      category: 'Księgowość',
      paid: true,
    },
    {
      daysAgo: 24,
      seller: B_LEASING,
      title: 'Rata leasingowa – Ford Transit',
      net: 2380,
      vat: '23',
      category: 'Leasing aut',
      paid: true,
    },
    {
      daysAgo: 19,
      seller: B_HURT,
      title: 'Płytki, klej, fugi – lokale 1–6',
      net: 22960,
      vat: '23',
      category: 'Materiały budowlane',
      project: 1,
      paid: false,
      dueDays: 30,
    },
    {
      daysAgo: 11,
      seller: B_HURT,
      title: 'Odzież robocza, kaski, rękawice',
      net: 1840,
      vat: '23',
      category: 'BHP',
      paid: true,
    },
    {
      daysAgo: 4,
      seller: B_HYDRO,
      title: 'Podwykonawstwo – biały montaż, lokale 1–6',
      net: 5400,
      vat: '23',
      category: 'Usługi podwykonawców',
      project: 1,
      paid: false,
      review: 'new',
      dueDays: 14,
    },
    {
      daysAgo: 2,
      seller: B_PALIWO,
      title: 'Paliwo – karta flotowa',
      net: 2210.8,
      vat: '23',
      category: 'Paliwo',
      paid: false,
      review: 'new',
      dueDays: 14,
    },
  ],
  offers: [
    {
      daysAgo: 15,
      title: 'Remont klatek schodowych – Wspólnota Lipowa 14',
      status: 'sent',
      buyer: {
        name: 'Wspólnota Mieszkaniowa Lipowa 14',
        nip: fakeNip(25),
        ...city('ul. Lipowa 14', '00-960', 'Łódź'),
        email: 'zarzad@lipowa14.example.com',
      },
      lines: [
        { name: 'Gładź gipsowa', unit: 'm²', qty: 640, price: 32, vat: '8' },
        { name: 'Malowanie ścian i sufitów (2 warstwy)', unit: 'm²', qty: 1180, price: 18, vat: '8' },
        { name: 'Malowanie balustrad farbą do metalu', unit: 'mb', qty: 96, price: 45, vat: '8' },
      ],
      notes: 'Termin realizacji: 6 tygodni od podpisania umowy. Materiały w cenie.',
    },
    {
      daysAgo: 8,
      title: 'Wykończenie biura 120 m²',
      status: 'draft',
      buyer: {
        name: 'Pracownia Architektoniczna Kreska',
        nip: fakeNip(26),
        ...city('ul. Projektantów 6', '00-964', 'Łódź'),
      },
      lines: [
        { name: 'Ścianka działowa z płyt GK', unit: 'm²', qty: 86, price: 95, vat: '23' },
        { name: 'Malowanie ścian i sufitów (2 warstwy)', unit: 'm²', qty: 410, price: 18, vat: '23' },
        { name: 'Układanie płytek podłogowych', unit: 'm²', qty: 24, price: 110, vat: '23' },
      ],
    },
    {
      daysAgo: 100,
      title: 'Docieplenie hali magazynowej',
      status: 'accepted',
      project: 2,
      buyer: B_HALA,
      lines: [
        { name: 'Ocieplenie styropianem 15 cm z tynkiem', unit: 'm²', qty: 1160, price: 165, vat: '23' },
        { name: 'Obróbki blacharskie', unit: 'mb', qty: 120, price: 65, vat: '23' },
      ],
    },
    {
      daysAgo: 35,
      title: 'Remont łazienki',
      status: 'rejected',
      buyer: { name: 'Marek Przykładowy', ...city('ul. Kwiatowa 8/3', '00-965', 'Łódź') },
      lines: [{ name: 'Remont łazienki – płytki i biały montaż', unit: 'kpl.', qty: 1, price: 16500, vat: '8' }],
    },
    {
      daysAgo: 3,
      title: 'Malowanie elewacji przedszkola',
      status: 'sent',
      buyer: B_SZKOLA,
      lines: [
        { name: 'Malowanie elewacji farbą silikonową', unit: 'm²', qty: 520, price: 38, vat: '23' },
        { name: 'Wynajem rusztowań', unit: 'dzień', qty: 14, price: 180, vat: '23' },
      ],
    },
  ],
  protocols: [],
  workers: [
    {
      first: 'Adam',
      last: 'Nowakowski',
      position: 'Kierownik robót',
      kind: 'employment_contract',
      gross: 9800,
      startDaysAgo: 900,
    },
    {
      first: 'Krzysztof',
      last: 'Malinowski',
      position: 'Brygadzista',
      kind: 'employment_contract',
      gross: 7600,
      startDaysAgo: 700,
    },
    {
      first: 'Joanna',
      last: 'Wiśniewska',
      position: 'Specjalistka ds. biura',
      kind: 'employment_contract',
      gross: 6200,
      startDaysAgo: 420,
    },
    {
      first: 'Paweł',
      last: 'Dąbek',
      position: 'Glazurnik',
      kind: 'civil_law',
      hourly: 42,
      startDaysAgo: 200,
      endInDays: 20,
    },
    {
      first: 'Marcin',
      last: 'Lis',
      position: 'Malarz',
      kind: 'civil_law',
      hourly: 38,
      startDaysAgo: 150,
      endInDays: 90,
    },
    {
      first: 'Oleksandr',
      last: 'Kowal',
      position: 'Monter płyt GK',
      kind: 'civil_law',
      hourly: 40,
      startDaysAgo: 120,
      endInDays: 5,
    },
  ],
  vehicles: [
    {
      registration: 'EL 0DEMO1',
      make: 'Ford',
      model: 'Transit',
      year: 2022,
      vin: 'WF0XXXTTGXDEM0001',
      fuel: 'diesel',
      odometer: 84200,
      inspectionInDays: 24,
      driver: 'Krzysztof Malinowski',
    },
    {
      registration: 'EL 0DEMO2',
      make: 'Renault',
      model: 'Master',
      year: 2020,
      vin: 'VF1MADEM000000002',
      fuel: 'diesel',
      odometer: 151300,
      inspectionInDays: 160,
      driver: 'Adam Nowakowski',
    },
  ],
  policies: [
    {
      number: 'OCD/2026/004512',
      type: 'oc_firm',
      insurer: 'TU Bezpieczna Demo S.A.',
      object: 'OC działalności: roboty budowlane i wykończeniowe, suma 1 000 000 zł',
      startDaysAgo: 220,
      premium: 4800,
      frequency: 'quarterly',
      agent: 'Agencja Ubezpieczeń Demo, Anna Polisowa',
      notes: 'Obejmuje szkody wyrządzone podwykonawcom i w mieniu powierzonym.',
    },
    {
      number: 'MAJ/2026/001187',
      type: 'property',
      insurer: 'Ochrona Demo TUiR S.A.',
      object: 'Sprzęt i narzędzia budowlane (rusztowania, elektronarzędzia)',
      startDaysAgo: 340,
      endInDays: 25,
      premium: 1650,
      frequency: 'annual',
      agent: 'Agencja Ubezpieczeń Demo, Anna Polisowa',
    },
    {
      number: 'KOM/2026/778201',
      type: 'oc_auto',
      insurer: 'TU Bezpieczna Demo S.A.',
      object: 'Ford Transit EL 0DEMO1',
      vehicle: 0,
      startDaysAgo: 150,
      premium: 2140,
      frequency: 'annual',
      agent: 'Agencja Ubezpieczeń Demo, Anna Polisowa',
      notes: 'Pakiet OC + AC + NNW, assistance 24h.',
    },
    {
      number: 'KOM/2026/778202',
      type: 'oc_auto',
      insurer: 'Ochrona Demo TUiR S.A.',
      object: 'Renault Master EL 0DEMO2',
      vehicle: 1,
      startDaysAgo: 352,
      endInDays: 13,
      premium: 1380,
      frequency: 'annual',
    },
  ],
  bankExtras: [
    { daysAgo: 52, amount: -9840, name: 'ZUS', title: 'Składki ZUS za poprzedni miesiąc' },
    { daysAgo: 22, amount: -9910, name: 'ZUS', title: 'Składki ZUS za poprzedni miesiąc' },
    { daysAgo: 52, amount: -2410, name: 'Urząd Skarbowy', title: 'PIT-4 zaliczki pracowników' },
    { daysAgo: 22, amount: -2455, name: 'Urząd Skarbowy', title: 'PIT-4 zaliczki pracowników' },
    { daysAgo: 49, amount: -14320, name: 'Wynagrodzenia', title: 'Wypłaty za poprzedni miesiąc' },
    { daysAgo: 19, amount: -14460, name: 'Wynagrodzenia', title: 'Wypłaty za poprzedni miesiąc' },
    { daysAgo: 30, amount: -45.9, name: 'Bank Demo S.A.', title: 'Opłata za prowadzenie rachunku' },
    { daysAgo: 0, amount: -45.9, name: 'Bank Demo S.A.', title: 'Opłata za prowadzenie rachunku' },
  ],
}

// MYJNIA I OKLEJANIE AUT
const A_FOLIE: DemoParty = {
  name: 'Folie Premium Hurt sp. z o.o.',
  nip: fakeNip(31),
  ...city('ul. Foliowa 21', '00-970', 'Poznań'),
  email: 'zamowienia@foliepremium.example.com',
}
const A_CHEMIA: DemoParty = {
  name: 'Chemia Detailing Pro',
  nip: fakeNip(32),
  ...city('ul. Polerska 5', '00-971', 'Poznań'),
}
const A_WODA: DemoParty = {
  name: 'Wodociągi Miejskie Demo sp. z o.o.',
  nip: fakeNip(33),
  ...city('ul. Wodna 1', '00-972', 'Poznań'),
}
const A_PRAD: DemoParty = {
  name: 'Energia Miejska Demo S.A.',
  nip: fakeNip(34),
  ...city('ul. Energetyków 2', '00-973', 'Poznań'),
}
const A_HALA: DemoParty = {
  name: 'Wynajem Hal Przemysłowa 5 sp. z o.o.',
  nip: fakeNip(35),
  ...city('ul. Przemysłowa 5', '00-974', 'Poznań'),
}
const A_REKLAMA: DemoParty = {
  name: 'Reklama Lokalna Demo',
  nip: fakeNip(36),
  ...city('ul. Plakatowa 9', '00-975', 'Poznań'),
}

const A_FLOTA: DemoParty = {
  name: 'Flota Kurierska Demo sp. z o.o.',
  nip: fakeNip(41),
  ...city('ul. Paczkowa 30', '00-976', 'Poznań'),
  email: 'flota@kurierdemo.example.com',
  phone: '+48 000 200 300',
}
const A_SALON: DemoParty = {
  name: 'Autoplac Demo Salon Samochodowy',
  nip: fakeNip(42),
  ...city('ul. Motoryzacyjna 77', '00-977', 'Poznań'),
  email: 'serwis@autoplac.example.com',
}
const A_JAN: DemoParty = {
  name: 'Jan Przykładowy',
  ...city('ul. Słoneczna 4/12', '00-978', 'Poznań'),
  email: 'jan.przykladowy@example.com',
  phone: '+48 000 300 401',
}
const A_ANNA: DemoParty = {
  name: 'Anna Testowa',
  ...city('os. Zielone 9/3', '00-979', 'Poznań'),
  email: 'anna.testowa@example.com',
  phone: '+48 000 300 402',
}
const A_PIOTR: DemoParty = {
  name: 'Piotr Demonstracyjny',
  ...city('ul. Brzozowa 11', '00-980', 'Swarzędz'),
  phone: '+48 000 300 403',
}

const RAV4: DemoVehicleInfo = {
  registration: 'PO 1DEMO',
  vin: 'JTMRDEM0000000001',
  make: 'Toyota',
  model: 'RAV4 Hybrid',
  year: 2024,
  color: 'biały perłowy',
  mileage: 8400,
}
const BMW: DemoVehicleInfo = {
  registration: 'PZ 2DEMO',
  vin: 'WBADEM00000000002',
  make: 'BMW',
  model: 'Seria 3 Touring',
  year: 2021,
  color: 'czarny metalik',
  mileage: 61200,
}
const OCTAVIA: DemoVehicleInfo = {
  registration: 'PSW 3DEM',
  vin: 'TMBDEM00000000003',
  make: 'Skoda',
  model: 'Octavia',
  year: 2019,
  color: 'szary',
  mileage: 128900,
}
const SPRINTER: DemoVehicleInfo = {
  registration: 'PO 4DEMO',
  vin: 'WDBDEM00000000004',
  make: 'Mercedes-Benz',
  model: 'Sprinter',
  year: 2023,
  color: 'biały',
  mileage: 45100,
}

const auto: DemoDataset = {
  company: {
    name: 'AutoBlask Demo sp. z o.o.',
    nip: fakeNip(2),
    regon: '000000002',
    street: 'ul. Lakiernicza 3',
    postal: '00-969',
    city: 'Poznań',
    voivodeship: 'wielkopolskie',
    legal_form: 'spolka_zoo',
    tax_form: 'cit_9',
    accounting_records: 'pelna_ksiegowosc',
    pkd_main: '45.20.Z',
    email: 'kontakt@autoblask-demo.example.com',
    phone: '+48 000 400 500',
    bank: 'Bank Demo S.A.',
  },
  categories: ['Folie i materiały', 'Chemia i kosmetyki', 'Media (woda, prąd)', 'Najem hali', 'Reklama', 'Narzędzia'],
  projects: [],
  products: [
    { name: 'Mycie ręczne zewnętrzne', kind: 'service', unit: 'usł.', price: 65, vat: '23', category: 'Mycie' },
    {
      name: 'Mycie kompleksowe (zewnątrz + wnętrze)',
      kind: 'service',
      unit: 'usł.',
      price: 149,
      vat: '23',
      category: 'Mycie',
    },
    { name: 'Pranie tapicerki', kind: 'service', unit: 'usł.', price: 280, vat: '23', category: 'Detailing' },
    {
      name: 'Korekta lakieru jednoetapowa',
      kind: 'service',
      unit: 'usł.',
      price: 890,
      vat: '23',
      category: 'Detailing',
    },
    { name: 'Powłoka ceramiczna 3 lata', kind: 'service', unit: 'usł.', price: 1590, vat: '23', category: 'Detailing' },
    {
      name: 'Folia PPF – pełny przód (maska, zderzak, błotniki, lusterka)',
      kind: 'service',
      unit: 'kpl.',
      price: 4200,
      vat: '23',
      category: 'Oklejanie',
    },
    { name: 'Folia PPF – całe auto', kind: 'service', unit: 'kpl.', price: 11900, vat: '23', category: 'Oklejanie' },
    {
      name: 'Zmiana koloru folią (całe auto)',
      kind: 'service',
      unit: 'kpl.',
      price: 7900,
      vat: '23',
      category: 'Oklejanie',
    },
    {
      name: 'Przyciemnianie szyb tylnych',
      kind: 'service',
      unit: 'kpl.',
      price: 690,
      vat: '23',
      category: 'Oklejanie',
    },
    { name: 'Dechroming (czarne listwy)', kind: 'service', unit: 'kpl.', price: 950, vat: '23', category: 'Oklejanie' },
    {
      name: 'Abonament mycia floty (auto dostawcze)',
      kind: 'service',
      unit: 'szt.',
      price: 95,
      vat: '23',
      category: 'Flota',
    },
    {
      name: 'Folia PPF błyszcząca 152 cm',
      kind: 'product',
      unit: 'mb',
      price: 420,
      vat: '23',
      category: 'Folie',
      stock: 38,
      minStock: 15,
      purchasePrice: 285,
    },
    {
      name: 'Folia kolorowa satynowa – szary Nardo 152 cm',
      kind: 'product',
      unit: 'mb',
      price: 160,
      vat: '23',
      category: 'Folie',
      stock: 9,
      minStock: 18,
      purchasePrice: 98,
    },
    {
      name: 'Folia do przyciemniania szyb 50 cm',
      kind: 'product',
      unit: 'mb',
      price: 45,
      vat: '23',
      category: 'Folie',
      stock: 60,
      minStock: 20,
      purchasePrice: 21,
    },
    {
      name: 'Szampon aktywny 20 l',
      kind: 'product',
      unit: 'kanister',
      price: 210,
      vat: '23',
      category: 'Chemia',
      stock: 6,
      minStock: 3,
      purchasePrice: 140,
    },
    {
      name: 'Powłoka ceramiczna 50 ml',
      kind: 'product',
      unit: 'szt.',
      price: 390,
      vat: '23',
      category: 'Chemia',
      stock: 4,
      minStock: 5,
      purchasePrice: 240,
    },
    {
      name: 'Mikrofibra 40×40',
      kind: 'product',
      unit: 'szt.',
      price: 9,
      vat: '23',
      category: 'Akcesoria',
      stock: 140,
      minStock: 50,
      purchasePrice: 4.2,
    },
  ],
  sales: [
    {
      daysAgo: 70,
      buyer: A_FLOTA,
      paid: 'paid',
      lines: [{ name: 'Abonament mycia floty (auto dostawcze)', unit: 'szt.', qty: 48, price: 95, vat: '23' }],
    },
    {
      daysAgo: 40,
      buyer: A_FLOTA,
      paid: 'paid',
      lines: [{ name: 'Abonament mycia floty (auto dostawcze)', unit: 'szt.', qty: 52, price: 95, vat: '23' }],
    },
    {
      daysAgo: 10,
      buyer: A_FLOTA,
      paid: 'unpaid',
      dueDays: 21,
      lines: [
        { name: 'Abonament mycia floty (auto dostawcze)', unit: 'szt.', qty: 50, price: 95, vat: '23' },
        { name: 'Pranie tapicerki – Sprinter PO 4DEMO', unit: 'usł.', qty: 1, price: 280, vat: '23' },
      ],
    },
    {
      daysAgo: 64,
      buyer: A_SALON,
      paid: 'paid',
      lines: [
        { name: 'Przygotowanie aut do sprzedaży (mycie + korekta)', unit: 'szt.', qty: 6, price: 640, vat: '23' },
      ],
    },
    {
      daysAgo: 30,
      buyer: A_SALON,
      paid: 'partial',
      lines: [
        {
          name: 'Folia PPF – pełny przód (maska, zderzak, błotniki, lusterka)',
          unit: 'kpl.',
          qty: 2,
          price: 4200,
          vat: '23',
        },
      ],
    },
    {
      daysAgo: 55,
      buyer: null,
      buyerPerson: 'Jan Przykładowy',
      paid: 'paid',
      method: 'card',
      lines: [
        { name: 'Powłoka ceramiczna 3 lata', unit: 'usł.', qty: 1, price: 1590, vat: '23' },
        { name: 'Korekta lakieru jednoetapowa', unit: 'usł.', qty: 1, price: 890, vat: '23' },
      ],
    },
    {
      daysAgo: 18,
      buyer: null,
      buyerPerson: 'Anna Testowa',
      paid: 'paid',
      method: 'card',
      lines: [
        {
          name: 'Folia PPF – pełny przód (maska, zderzak, błotniki, lusterka) – Toyota RAV4 PO 1DEMO',
          unit: 'kpl.',
          qty: 1,
          price: 4200,
          vat: '23',
        },
        { name: 'Przyciemnianie szyb tylnych', unit: 'kpl.', qty: 1, price: 690, vat: '23' },
      ],
    },
    {
      daysAgo: 14,
      buyer: null,
      buyerPerson: 'Piotr Demonstracyjny',
      paid: 'paid',
      method: 'cash',
      lines: [
        { name: 'Mycie kompleksowe (zewnątrz + wnętrze)', unit: 'usł.', qty: 1, price: 149, vat: '23' },
        { name: 'Pranie tapicerki', unit: 'usł.', qty: 1, price: 280, vat: '23' },
      ],
    },
    {
      daysAgo: 4,
      buyer: null,
      buyerPerson: 'Klient detaliczny',
      paid: 'paid',
      method: 'card',
      lines: [{ name: 'Dechroming (czarne listwy)', unit: 'kpl.', qty: 1, price: 950, vat: '23' }],
    },
  ],
  purchases: [
    {
      daysAgo: 80,
      seller: A_FOLIE,
      title: 'Folia PPF 152 cm – 30 mb',
      net: 8550,
      vat: '23',
      category: 'Folie i materiały',
      paid: true,
    },
    {
      daysAgo: 72,
      seller: A_CHEMIA,
      title: 'Szampony, glinki, pady polerskie',
      net: 2380,
      vat: '23',
      category: 'Chemia i kosmetyki',
      paid: true,
    },
    {
      daysAgo: 65,
      seller: A_HALA,
      title: 'Najem hali – miesiąc',
      net: 6500,
      vat: '23',
      category: 'Najem hali',
      paid: true,
    },
    {
      daysAgo: 62,
      seller: A_WODA,
      title: 'Woda i ścieki',
      net: 1240,
      vat: '8',
      category: 'Media (woda, prąd)',
      paid: true,
    },
    {
      daysAgo: 60,
      seller: A_PRAD,
      title: 'Energia elektryczna',
      net: 1890,
      vat: '23',
      category: 'Media (woda, prąd)',
      paid: true,
    },
    {
      daysAgo: 48,
      seller: A_FOLIE,
      title: 'Folia satynowa szary Nardo – 20 mb',
      net: 1960,
      vat: '23',
      category: 'Folie i materiały',
      paid: true,
    },
    {
      daysAgo: 35,
      seller: A_HALA,
      title: 'Najem hali – miesiąc',
      net: 6500,
      vat: '23',
      category: 'Najem hali',
      paid: true,
    },
    { daysAgo: 33, seller: A_REKLAMA, title: 'Banery i ulotki', net: 1150, vat: '23', category: 'Reklama', paid: true },
    {
      daysAgo: 31,
      seller: A_PRAD,
      title: 'Energia elektryczna',
      net: 2010,
      vat: '23',
      category: 'Media (woda, prąd)',
      paid: true,
    },
    {
      daysAgo: 20,
      seller: A_CHEMIA,
      title: 'Powłoki ceramiczne, mikrofibry',
      net: 3120,
      vat: '23',
      category: 'Chemia i kosmetyki',
      paid: true,
    },
    {
      daysAgo: 5,
      seller: A_HALA,
      title: 'Najem hali – miesiąc',
      net: 6500,
      vat: '23',
      category: 'Najem hali',
      paid: false,
      dueDays: 10,
    },
    {
      daysAgo: 2,
      seller: A_FOLIE,
      title: 'Folia PPF 152 cm – 20 mb',
      net: 5700,
      vat: '23',
      category: 'Folie i materiały',
      paid: false,
      review: 'new',
      dueDays: 14,
    },
  ],
  offers: [
    {
      daysAgo: 24,
      title: 'Folia PPF pełny przód + przyciemnianie szyb',
      status: 'accepted',
      buyer: A_ANNA,
      vehicle: RAV4,
      lines: [
        {
          name: 'Folia PPF – pełny przód (maska, zderzak, błotniki, lusterka)',
          unit: 'kpl.',
          qty: 1,
          price: 4200,
          vat: '23',
        },
        { name: 'Przyciemnianie szyb tylnych', unit: 'kpl.', qty: 1, price: 690, vat: '23' },
      ],
      notes: 'Czas realizacji: 2 dni robocze. Gwarancja na folię PPF: 10 lat.',
    },
    {
      daysAgo: 6,
      title: 'Zmiana koloru na szary Nardo satyna',
      status: 'sent',
      buyer: A_JAN,
      vehicle: BMW,
      lines: [
        { name: 'Zmiana koloru folią (całe auto)', unit: 'kpl.', qty: 1, price: 7900, vat: '23' },
        { name: 'Dechroming (czarne listwy)', unit: 'kpl.', qty: 1, price: 950, vat: '23' },
        { name: 'Mycie kompleksowe (zewnątrz + wnętrze)', unit: 'usł.', qty: 1, price: 149, vat: '23' },
      ],
      notes: 'Auto zostawiamy na 5 dni. Przed oklejeniem dekontaminacja lakieru w cenie.',
    },
    {
      daysAgo: 2,
      title: 'Korekta lakieru i powłoka ceramiczna',
      status: 'draft',
      buyer: A_PIOTR,
      vehicle: OCTAVIA,
      lines: [
        { name: 'Korekta lakieru jednoetapowa', unit: 'usł.', qty: 1, price: 890, vat: '23' },
        { name: 'Powłoka ceramiczna 3 lata', unit: 'usł.', qty: 1, price: 1590, vat: '23' },
      ],
    },
    {
      daysAgo: 16,
      title: 'Pranie tapicerki auta flotowego',
      status: 'accepted',
      buyer: A_FLOTA,
      vehicle: SPRINTER,
      lines: [{ name: 'Pranie tapicerki', unit: 'usł.', qty: 1, price: 280, vat: '23' }],
    },
  ],
  protocols: [
    {
      offerIndex: 0,
      daysAgo: 18,
      status: 'done',
      works: [
        {
          name: 'Folia PPF – pełny przód (maska, zderzak, błotniki, lusterka)',
          done: true,
          note: 'Krawędzie zawinięte, bez łączeń na masce',
        },
        { name: 'Przyciemnianie szyb tylnych', done: true, note: 'Folia 20%' },
      ],
      photos: [
        { url: '/demo/auto-przed.svg', label: 'Przód przed oklejeniem', stage: 'before' },
        { url: '/demo/auto-po.svg', label: 'Przód po oklejeniu folią PPF', stage: 'after' },
        { url: '/demo/auto-szyby.svg', label: 'Przyciemnione szyby tylne', stage: 'after' },
      ],
      notes: 'Klientka poinformowana: nie myć auta myjką ciśnieniową przez 7 dni.',
      handedOverTo: 'Anna Testowa',
    },
    {
      offerIndex: 3,
      daysAgo: 12,
      status: 'done',
      works: [{ name: 'Pranie tapicerki', done: true, note: 'Plamy z oleju na fotelu kierowcy usunięte częściowo' }],
      photos: [
        { url: '/demo/auto-przed.svg', label: 'Stan przy przyjęciu', stage: 'before' },
        { url: '/demo/auto-po.svg', label: 'Stan po praniu', stage: 'after' },
      ],
      notes: 'Przebieg przy odbiorze: 45 180 km.',
      handedOverTo: 'Kierowca floty',
    },
  ],
  workers: [
    {
      first: 'Michał',
      last: 'Szymański',
      position: 'Kierownik studia, oklejacz',
      kind: 'employment_contract',
      gross: 8200,
      startDaysAgo: 600,
    },
    {
      first: 'Kacper',
      last: 'Wójcik',
      position: 'Detailer',
      kind: 'employment_contract',
      gross: 5600,
      startDaysAgo: 300,
    },
    {
      first: 'Natalia',
      last: 'Kaczmarek',
      position: 'Obsługa klienta',
      kind: 'employment_contract',
      gross: 4900,
      startDaysAgo: 210,
    },
    {
      first: 'Bartosz',
      last: 'Zieliński',
      position: 'Myjący (weekendy)',
      kind: 'civil_law',
      hourly: 32,
      startDaysAgo: 90,
      endInDays: 60,
    },
  ],
  vehicles: [
    {
      registration: 'PO 5DEMO',
      make: 'Fiat',
      model: 'Doblo Maxi',
      year: 2021,
      vin: 'ZFA26300000DEM005',
      fuel: 'diesel',
      odometer: 96400,
      inspectionInDays: 35,
      driver: 'Kacper Wójcik',
    },
  ],
  policies: [
    {
      number: 'OCD/2026/009934',
      type: 'oc_firm',
      insurer: 'TU Bezpieczna Demo S.A.',
      object: 'OC działalności: myjnia, detailing i oklejanie aut, w tym auta klientów w przechowaniu',
      startDaysAgo: 120,
      premium: 3200,
      frequency: 'annual',
      agent: 'Agencja Ubezpieczeń Demo, Anna Polisowa',
      notes: 'Rozszerzenie o szkody w pojazdach klientów pozostawionych w studiu.',
    },
    {
      number: 'MAJ/2026/004410',
      type: 'property',
      insurer: 'Ochrona Demo TUiR S.A.',
      object: 'Hala studia, myjnia bezdotykowa, zapas folii',
      startDaysAgo: 300,
      endInDays: 40,
      premium: 2280,
      frequency: 'annual',
    },
    {
      number: 'KOM/2026/551903',
      type: 'oc_auto',
      insurer: 'TU Bezpieczna Demo S.A.',
      object: 'Fiat Doblo PO 5DEMO (mobilne mycie)',
      vehicle: 0,
      startDaysAgo: 340,
      endInDays: 18,
      premium: 1490,
      frequency: 'annual',
      agent: 'Agencja Ubezpieczeń Demo, Anna Polisowa',
      notes: 'OC + AC, holowanie do 200 km.',
    },
  ],
  bankExtras: [
    { daysAgo: 52, amount: -6210, name: 'ZUS', title: 'Składki ZUS za poprzedni miesiąc' },
    { daysAgo: 22, amount: -6250, name: 'ZUS', title: 'Składki ZUS za poprzedni miesiąc' },
    { daysAgo: 49, amount: -12120, name: 'Wynagrodzenia', title: 'Wypłaty za poprzedni miesiąc' },
    { daysAgo: 19, amount: -12240, name: 'Wynagrodzenia', title: 'Wypłaty za poprzedni miesiąc' },
    { daysAgo: 50, amount: 3860.4, name: 'Terminal płatniczy Demo', title: 'Rozliczenie płatności kartą' },
    { daysAgo: 20, amount: 6021.5, name: 'Terminal płatniczy Demo', title: 'Rozliczenie płatności kartą' },
    { daysAgo: 30, amount: -39, name: 'Bank Demo S.A.', title: 'Opłata za prowadzenie rachunku' },
  ],
  // Mycie i drobny detailing klientów prywatnych: paragony z kasy
  cashReports: [
    { monthsAgo: 3, receipts: 684, gross: { '23': 28740.0 }, register: 'BEB 21004417' },
    { monthsAgo: 2, receipts: 731, gross: { '23': 31215.5 }, register: 'BEB 21004417' },
    { monthsAgo: 1, receipts: 802, gross: { '23': 34480.0 }, register: 'BEB 21004417' },
    { daysAgo: 3, receipts: 27, gross: { '23': 1185.0 }, register: 'BEB 21004417' },
    { daysAgo: 2, receipts: 31, gross: { '23': 1342.0 }, register: 'BEB 21004417' },
    { daysAgo: 1, receipts: 24, gross: { '23': 1020.0 }, register: 'BEB 21004417' },
  ],
  vehicleHistoryWorkers: [
    { name: 'Kacper Wójcik', phone: '+48000300511' },
    { name: 'Bartosz Zieliński', phone: '+48000300512' },
  ],
  vehicleHistory: [
    {
      plate: 'PO1DEMO',
      make: 'Toyota',
      model: 'RAV4 Hybrid',
      year: 2024,
      color: 'biały perłowy',
      vin: 'JTMRDEM0000000001',
      customer: A_ANNA,
      notes: 'Klientka prosi o mycie bez szczotki. Auto pod folią PPF: tylko mycie ręczne.',
      entries: [
        {
          daysAgo: 300,
          kind: 'coating',
          mileage: 1200,
          description: 'Korekta lakieru po salonie i powłoka ceramiczna 3 lata.',
          products: 'Powłoka ceramiczna 50 ml, pasta one-step',
          price: 1590,
          invoice: 'FV 12/02/2026',
          warrantyInDays: 795,
          nextInDays: 65,
          photos: [
            { file: 'auto-przed.svg', stage: 'before' },
            { file: 'auto-po.svg', stage: 'after' },
            { file: 'vh-faktura.svg', stage: 'document' },
          ],
        },
        {
          daysAgo: 18,
          kind: 'wrap',
          mileage: 8350,
          description:
            'Folia PPF pełny przód: maska, zderzak, błotniki, lusterka. Krawędzie zawinięte, bez łączeń na masce.',
          products: 'Folia PPF błyszcząca 152 cm – 6 mb',
          price: 4200,
          invoice: 'FV 4/12/2026',
          warrantyInDays: 3632,
          nextInDays: 347,
          photos: [
            { file: 'vh-rysa.svg', stage: 'damage' },
            { file: 'auto-przed.svg', stage: 'before' },
            { file: 'auto-po.svg', stage: 'after' },
          ],
        },
        {
          daysAgo: 18,
          kind: 'tint',
          mileage: 8350,
          description: 'Przyciemnianie szyb tylnych, folia 20%.',
          products: 'Folia do przyciemniania szyb 50 cm – 4 mb',
          price: 690,
          invoice: 'FV 4/12/2026',
          warrantyInDays: 1808,
          photos: [{ file: 'auto-szyby.svg', stage: 'after' }],
        },
        {
          daysAgo: 4,
          kind: 'wash',
          mileage: 8420,
          description: 'Mycie ręczne zewnętrzne, pierwsze po oklejeniu.',
          price: 65,
          worker: 0,
          photos: [
            { file: 'auto-przed.svg', stage: 'before' },
            { file: 'auto-po.svg', stage: 'after' },
          ],
        },
      ],
    },
    {
      plate: 'PZ2DEMO',
      make: 'BMW',
      model: 'Seria 3 Touring',
      year: 2021,
      color: 'czarny metalik',
      vin: 'WBADEM00000000002',
      customer: A_JAN,
      notes: 'Co roku konserwacja podwozia przed zimą. Zainteresowany zmianą koloru (oferta wysłana).',
      entries: [
        {
          daysAgo: 410,
          kind: 'underbody',
          mileage: 44800,
          description: 'Mycie podwozia, usunięcie nalotu rdzy z wahaczy, konserwacja podwozia i profili zamkniętych.',
          products: 'Preparat bitumiczny 2 l, wosk do profili 1 l',
          price: 1450,
          invoice: 'FV 31/11/2025',
          warrantyInDays: -45,
          nextInDays: -45,
          photos: [
            { file: 'vh-podwozie-przed.svg', stage: 'before' },
            { file: 'vh-podwozie-po.svg', stage: 'after' },
          ],
        },
        {
          daysAgo: 220,
          kind: 'soundproof',
          mileage: 51300,
          description: 'Wygłuszenie 4 drzwi i bagażnika: mata butylowa + pianka. Klient zgłaszał szum przy 120 km/h.',
          products: 'Mata butylowa 2 mm – 3,5 m², pianka 10 mm – 2 m²',
          price: 2300,
          invoice: 'FV 18/05/2026',
          warrantyInDays: 510,
          photos: [{ file: 'vh-wygluszenie.svg', stage: 'after' }],
        },
        {
          daysAgo: 95,
          kind: 'repair',
          mileage: 57900,
          description: 'Usunięcie wgniecenia na tylnych drzwiach (PDR, bez lakierowania) i zaprawka odprysku na masce.',
          price: 450,
          invoice: 'FV 9/09/2026',
          photos: [
            { file: 'vh-rysa.svg', stage: 'damage' },
            { file: 'auto-po.svg', stage: 'after' },
          ],
        },
        {
          daysAgo: 12,
          kind: 'install',
          mileage: 61000,
          description: 'Montaż kamery cofania i czujników parkowania z przodu.',
          products: 'Kamera cofania HD, czujniki parkowania 4 szt.',
          price: 1180,
          invoice: 'FV 2/12/2026',
          warrantyInDays: 718,
          photos: [{ file: 'vh-faktura.svg', stage: 'document' }],
        },
        {
          daysAgo: 2,
          kind: 'wash',
          mileage: 61200,
          description: 'Mycie kompleksowe przed oklejeniem, ocena lakieru.',
          price: 149,
          worker: 1,
          photos: [
            { file: 'auto-przed.svg', stage: 'before' },
            { file: 'vh-licznik.svg', stage: 'other' },
          ],
        },
      ],
    },
    {
      plate: 'PSW3DEM',
      make: 'Skoda',
      model: 'Octavia',
      year: 2019,
      color: 'szary',
      vin: 'TMBDEM00000000003',
      customer: A_PIOTR,
      entries: [
        {
          daysAgo: 150,
          kind: 'interior',
          mileage: 121500,
          description: 'Pranie tapicerki i dywaników, ozonowanie, czyszczenie plastików.',
          products: 'Środek do prania tapicerki, ozonator 30 min',
          price: 380,
          invoice: 'FV 22/07/2026',
          photos: [
            { file: 'vh-wnetrze-przed.svg', stage: 'before' },
            { file: 'vh-wnetrze-po.svg', stage: 'after' },
          ],
        },
        {
          daysAgo: 45,
          kind: 'wash',
          mileage: 126800,
          description: 'Mycie kompleksowe (zewnątrz + wnętrze).',
          price: 149,
          worker: 0,
        },
        {
          daysAgo: 2,
          kind: 'inspection',
          mileage: 128900,
          description: 'Oględziny lakieru przed korektą: hologramy i rysy na drzwiach kierowcy. Oferta wysłana.',
          nextInDays: 9,
          photos: [{ file: 'vh-rysa.svg', stage: 'damage' }],
        },
      ],
    },
    {
      plate: 'PO4DEMO',
      make: 'Mercedes-Benz',
      model: 'Sprinter',
      year: 2023,
      color: 'biały',
      vin: 'WDBDEM00000000004',
      customer: A_FLOTA,
      notes: 'Auto z floty: mycie w abonamencie co tydzień, faktura zbiorcza na koniec miesiąca.',
      entries: [
        {
          daysAgo: 16,
          kind: 'interior',
          mileage: 45050,
          description: 'Pranie tapicerki: plamy z oleju na fotelu kierowcy usunięte częściowo.',
          price: 280,
          invoice: 'FV 1/12/2026',
          photos: [
            { file: 'vh-wnetrze-przed.svg', stage: 'before' },
            { file: 'vh-wnetrze-po.svg', stage: 'after' },
          ],
        },
        { daysAgo: 21, kind: 'wash', mileage: 44700, description: 'Mycie floty (abonament).', price: 95, worker: 1 },
        { daysAgo: 14, kind: 'wash', mileage: 45150, description: 'Mycie floty (abonament).', price: 95, worker: 1 },
        {
          daysAgo: 7,
          kind: 'wash',
          mileage: 45620,
          description: 'Mycie floty (abonament). Nowa rysa na tylnych drzwiach – zgłoszona kierowcy przy przyjęciu.',
          price: 95,
          worker: 0,
          photos: [
            { file: 'vh-rysa.svg', stage: 'damage' },
            { file: 'auto-po.svg', stage: 'after' },
          ],
        },
        {
          daysAgo: 0,
          kind: 'wash',
          mileage: 46080,
          description: 'Mycie floty (abonament).',
          price: 95,
          worker: 1,
          nextInDays: 7,
          photos: [{ file: 'auto-przed.svg', stage: 'before' }],
        },
      ],
    },
    {
      plate: 'PO6DEMO',
      make: 'Volvo',
      model: 'XC60',
      year: 2020,
      color: 'granatowy',
      customer: { name: 'Marta Przykładowa', phone: '+48 000 300 404', email: 'marta.przykladowa@example.com' },
      entries: [
        {
          daysAgo: 380,
          kind: 'coating',
          mileage: 62000,
          description: 'Korekta dwuetapowa i powłoka ceramiczna 3 lata. Przegląd powłoki co 12 miesięcy.',
          products: 'Powłoka ceramiczna 50 ml ×2',
          price: 2450,
          invoice: 'FV 40/12/2025',
          warrantyInDays: 715,
          nextInDays: -15,
          photos: [
            { file: 'auto-przed.svg', stage: 'before' },
            { file: 'auto-po.svg', stage: 'after' },
          ],
        },
        {
          daysAgo: 60,
          kind: 'underbody',
          mileage: 78400,
          description: 'Konserwacja podwozia przed zimą, zabezpieczenie progów.',
          products: 'Preparat bitumiczny 2 l',
          price: 1290,
          invoice: 'FV 11/10/2026',
          warrantyInDays: 305,
          nextInDays: 305,
          photos: [
            { file: 'vh-podwozie-przed.svg', stage: 'before' },
            { file: 'vh-podwozie-po.svg', stage: 'after' },
          ],
        },
      ],
    },
    {
      plate: 'PO7DEMO',
      make: 'Tesla',
      model: 'Model 3',
      year: 2023,
      color: 'czerwony',
      customer: { name: 'Tomasz Demowy', phone: '+48 000 300 405' },
      notes: 'Auto elektryczne: bez mycia silnika. Folia PPF na całym aucie.',
      entries: [
        {
          daysAgo: 240,
          kind: 'wrap',
          mileage: 15300,
          description: 'Folia PPF na całe auto, błyszcząca.',
          products: 'Folia PPF błyszcząca 152 cm – 17 mb',
          price: 11900,
          invoice: 'FV 7/04/2026',
          warrantyInDays: 3410,
          nextInDays: 125,
          photos: [
            { file: 'auto-przed.svg', stage: 'before' },
            { file: 'auto-po.svg', stage: 'after' },
            { file: 'vh-faktura.svg', stage: 'document' },
          ],
        },
        {
          daysAgo: 235,
          kind: 'soundproof',
          mileage: 15350,
          description: 'Wygłuszenie nadkoli i podłogi bagażnika.',
          products: 'Mata butylowa 2 mm – 2 m², mata akustyczna 1,5 m²',
          price: 1650,
          invoice: 'FV 9/04/2026',
          photos: [{ file: 'vh-wygluszenie.svg', stage: 'after' }],
        },
        {
          daysAgo: 30,
          kind: 'wash',
          mileage: 24100,
          description: 'Mycie ręczne zewnętrzne, odświeżenie powłoki na folii.',
          price: 120,
          worker: 0,
        },
      ],
    },
  ],
}

// KWIACIARNIA
const K_GIELDA: DemoParty = {
  name: 'Giełda Kwiatowa Hurt Demo sp. z o.o.',
  nip: fakeNip(51),
  ...city('ul. Ogrodnicza 50', '00-981', 'Kraków'),
  email: 'zamowienia@gielda.example.com',
}
const K_DONICZKI: DemoParty = {
  name: 'Ceramika i Doniczki Demo',
  nip: fakeNip(52),
  ...city('ul. Garncarska 7', '00-982', 'Kraków'),
}
const K_OPAK: DemoParty = {
  name: 'Wstążki i Opakowania Demo s.c.',
  nip: fakeNip(53),
  ...city('ul. Papierowa 2', '00-983', 'Kraków'),
}
const K_KURIER: DemoParty = {
  name: 'Dostawy Miejskie Demo',
  nip: fakeNip(54),
  ...city('ul. Kurierska 11', '00-984', 'Kraków'),
}
const K_NAJEM: DemoParty = {
  name: 'Kamienica Rynek Demo sp. z o.o.',
  nip: fakeNip(55),
  ...city('ul. Kwiatowa 1', '00-985', 'Kraków'),
}
const K_PRAD: DemoParty = {
  name: 'Energia Miejska Demo S.A.',
  nip: fakeNip(34),
  ...city('ul. Energetyków 2', '00-973', 'Poznań'),
}

const K_KANCELARIA: DemoParty = {
  name: 'Kancelaria Prawna Paragraf Demo',
  nip: fakeNip(61),
  ...city('ul. Sądowa 4', '00-986', 'Kraków'),
  email: 'sekretariat@paragraf.example.com',
}
const K_BIURO: DemoParty = {
  name: 'Biuro Projektowe Linia Demo sp. z o.o.',
  nip: fakeNip(62),
  ...city('ul. Kreślarska 15', '00-987', 'Kraków'),
  email: 'biuro@linia.example.com',
}
const K_HOTEL: DemoParty = {
  name: 'Hotel Pod Różą Demo sp. z o.o.',
  nip: fakeNip(63),
  ...city('ul. Różana 20', '00-988', 'Kraków'),
  email: 'recepcja@podroza.example.com',
}
const K_PARA: DemoParty = {
  name: 'Katarzyna i Michał Przykładowi',
  ...city('ul. Weselna 5', '00-989', 'Wieliczka'),
  email: 'para.mloda@example.com',
  phone: '+48 000 500 601',
}

const kwiaciarnia: DemoDataset = {
  company: {
    name: 'Kwiaciarnia Demo Anna Zielińska',
    nip: fakeNip(3),
    regon: '000000003',
    street: 'ul. Kwiatowa 1/2',
    postal: '00-985',
    city: 'Kraków',
    voivodeship: 'małopolskie',
    legal_form: 'jdg',
    tax_form: 'skala',
    accounting_records: 'kpir',
    pkd_main: '47.76.Z',
    email: 'zamowienia@kwiaciarnia-demo.example.com',
    phone: '+48 000 600 700',
    bank: 'Bank Demo S.A.',
  },
  categories: [
    'Kwiaty cięte (towar)',
    'Doniczki i rośliny',
    'Opakowania i wstążki',
    'Dostawy',
    'Najem lokalu',
    'Media',
  ],
  projects: [],
  products: [
    { name: 'Bukiet okolicznościowy (mały)', kind: 'product', unit: 'szt.', price: 69, vat: '8', category: 'Bukiety' },
    { name: 'Bukiet okolicznościowy (duży)', kind: 'product', unit: 'szt.', price: 159, vat: '8', category: 'Bukiety' },
    { name: 'Bukiet ślubny', kind: 'product', unit: 'szt.', price: 380, vat: '8', category: 'Śluby' },
    {
      name: 'Dekoracja kościoła (ławki + ołtarz)',
      kind: 'service',
      unit: 'kpl.',
      price: 2400,
      vat: '8',
      category: 'Śluby',
    },
    { name: 'Dekoracja stołu weselnego', kind: 'service', unit: 'mb', price: 120, vat: '8', category: 'Śluby' },
    {
      name: 'Abonament kwiatowy do biura (wymiana co tydzień)',
      kind: 'service',
      unit: 'mies.',
      price: 690,
      vat: '8',
      category: 'Firmy',
    },
    { name: 'Dostawa na terenie miasta', kind: 'service', unit: 'usł.', price: 25, vat: '23', category: 'Dostawa' },
    { name: 'Wieniec pogrzebowy', kind: 'product', unit: 'szt.', price: 290, vat: '8', category: 'Okolicznościowe' },
    {
      name: 'Róża czerwona 60 cm',
      kind: 'product',
      unit: 'szt.',
      price: 9,
      vat: '8',
      category: 'Kwiaty cięte',
      stock: 180,
      minStock: 100,
      purchasePrice: 3.6,
    },
    {
      name: 'Tulipan mix',
      kind: 'product',
      unit: 'szt.',
      price: 4.5,
      vat: '8',
      category: 'Kwiaty cięte',
      stock: 250,
      minStock: 100,
      purchasePrice: 1.7,
    },
    {
      name: 'Eustoma biała',
      kind: 'product',
      unit: 'szt.',
      price: 12,
      vat: '8',
      category: 'Kwiaty cięte',
      stock: 40,
      minStock: 50,
      purchasePrice: 5.1,
    },
    {
      name: 'Gipsówka',
      kind: 'product',
      unit: 'pęczek',
      price: 18,
      vat: '8',
      category: 'Kwiaty cięte',
      stock: 22,
      minStock: 10,
      purchasePrice: 7.5,
    },
    {
      name: 'Storczyk Phalaenopsis w doniczce',
      kind: 'product',
      unit: 'szt.',
      price: 79,
      vat: '8',
      category: 'Rośliny',
      stock: 14,
      minStock: 8,
      purchasePrice: 38,
    },
    {
      name: 'Osłonka ceramiczna 14 cm',
      kind: 'product',
      unit: 'szt.',
      price: 35,
      vat: '23',
      category: 'Akcesoria',
      stock: 30,
      minStock: 10,
      purchasePrice: 14,
    },
    {
      name: 'Papier florystyczny (rolka)',
      kind: 'product',
      unit: 'rolka',
      price: 45,
      vat: '23',
      category: 'Akcesoria',
      stock: 4,
      minStock: 6,
      purchasePrice: 22,
    },
  ],
  sales: [
    {
      daysAgo: 60,
      buyer: K_KANCELARIA,
      paid: 'paid',
      recurringTemplate: true,
      lines: [
        { name: 'Abonament kwiatowy do biura (wymiana co tydzień)', unit: 'mies.', qty: 1, price: 690, vat: '8' },
      ],
    },
    {
      daysAgo: 30,
      buyer: K_KANCELARIA,
      paid: 'paid',
      lines: [
        { name: 'Abonament kwiatowy do biura (wymiana co tydzień)', unit: 'mies.', qty: 1, price: 690, vat: '8' },
      ],
    },
    {
      daysAgo: 1,
      buyer: K_KANCELARIA,
      paid: 'unpaid',
      lines: [
        { name: 'Abonament kwiatowy do biura (wymiana co tydzień)', unit: 'mies.', qty: 1, price: 690, vat: '8' },
      ],
    },
    {
      daysAgo: 60,
      buyer: K_BIURO,
      paid: 'paid',
      lines: [
        { name: 'Abonament kwiatowy do biura (wymiana co tydzień)', unit: 'mies.', qty: 2, price: 690, vat: '8' },
      ],
    },
    {
      daysAgo: 30,
      buyer: K_BIURO,
      paid: 'paid',
      lines: [
        { name: 'Abonament kwiatowy do biura (wymiana co tydzień)', unit: 'mies.', qty: 2, price: 690, vat: '8' },
      ],
    },
    {
      daysAgo: 1,
      buyer: K_BIURO,
      paid: 'unpaid',
      lines: [
        { name: 'Abonament kwiatowy do biura (wymiana co tydzień)', unit: 'mies.', qty: 2, price: 690, vat: '8' },
      ],
    },
    {
      daysAgo: 47,
      buyer: K_HOTEL,
      paid: 'paid',
      lines: [
        { name: 'Kompozycje do recepcji i restauracji', unit: 'szt.', qty: 6, price: 210, vat: '8' },
        { name: 'Dostawa na terenie miasta', unit: 'usł.', qty: 2, price: 25, vat: '23' },
      ],
    },
    {
      daysAgo: 15,
      buyer: K_HOTEL,
      paid: 'partial',
      lines: [{ name: 'Dekoracja sali na konferencję', unit: 'kpl.', qty: 1, price: 1850, vat: '8' }],
    },
    {
      daysAgo: 38,
      buyer: null,
      buyerPerson: 'Katarzyna i Michał Przykładowi',
      paid: 'paid',
      method: 'transfer',
      lines: [
        { name: 'Bukiet ślubny', unit: 'szt.', qty: 1, price: 380, vat: '8' },
        { name: 'Dekoracja kościoła (ławki + ołtarz)', unit: 'kpl.', qty: 1, price: 2400, vat: '8' },
        { name: 'Dekoracja stołu weselnego', unit: 'mb', qty: 24, price: 120, vat: '8' },
      ],
    },
    {
      daysAgo: 25,
      buyer: null,
      buyerPerson: 'Klient detaliczny',
      paid: 'paid',
      method: 'card',
      lines: [{ name: 'Wieniec pogrzebowy', unit: 'szt.', qty: 2, price: 290, vat: '8' }],
    },
    {
      daysAgo: 7,
      buyer: null,
      buyerPerson: 'Klient detaliczny',
      paid: 'paid',
      method: 'cash',
      lines: [
        { name: 'Bukiet okolicznościowy (duży)', unit: 'szt.', qty: 1, price: 159, vat: '8' },
        { name: 'Dostawa na terenie miasta', unit: 'usł.', qty: 1, price: 25, vat: '23' },
      ],
    },
  ],
  purchases: [
    {
      daysAgo: 63,
      seller: K_GIELDA,
      title: 'Kwiaty cięte – dostawa tygodniowa',
      net: 1820,
      vat: '8',
      category: 'Kwiaty cięte (towar)',
      paid: true,
    },
    {
      daysAgo: 56,
      seller: K_GIELDA,
      title: 'Kwiaty cięte – dostawa tygodniowa',
      net: 1640,
      vat: '8',
      category: 'Kwiaty cięte (towar)',
      paid: true,
    },
    {
      daysAgo: 49,
      seller: K_GIELDA,
      title: 'Kwiaty cięte – dostawa tygodniowa',
      net: 1980,
      vat: '8',
      category: 'Kwiaty cięte (towar)',
      paid: true,
    },
    {
      daysAgo: 42,
      seller: K_GIELDA,
      title: 'Kwiaty na wesele (eustoma, róże, gipsówka)',
      net: 1460,
      vat: '8',
      category: 'Kwiaty cięte (towar)',
      paid: true,
    },
    {
      daysAgo: 60,
      seller: K_NAJEM,
      title: 'Najem lokalu – miesiąc',
      net: 3200,
      vat: '23',
      category: 'Najem lokalu',
      paid: true,
    },
    {
      daysAgo: 30,
      seller: K_NAJEM,
      title: 'Najem lokalu – miesiąc',
      net: 3200,
      vat: '23',
      category: 'Najem lokalu',
      paid: true,
    },
    {
      daysAgo: 1,
      seller: K_NAJEM,
      title: 'Najem lokalu – miesiąc',
      net: 3200,
      vat: '23',
      category: 'Najem lokalu',
      paid: false,
      review: 'new',
      dueDays: 10,
    },
    {
      daysAgo: 44,
      seller: K_DONICZKI,
      title: 'Storczyki i osłonki',
      net: 980,
      vat: '8',
      category: 'Doniczki i rośliny',
      paid: true,
    },
    {
      daysAgo: 37,
      seller: K_OPAK,
      title: 'Papier florystyczny, wstążki, gąbki',
      net: 640,
      vat: '23',
      category: 'Opakowania i wstążki',
      paid: true,
    },
    {
      daysAgo: 28,
      seller: K_KURIER,
      title: 'Dostawy kurierskie – miesiąc',
      net: 520,
      vat: '23',
      category: 'Dostawy',
      paid: true,
    },
    {
      daysAgo: 21,
      seller: K_GIELDA,
      title: 'Kwiaty cięte – dostawa tygodniowa',
      net: 1720,
      vat: '8',
      category: 'Kwiaty cięte (towar)',
      paid: true,
    },
    {
      daysAgo: 14,
      seller: K_GIELDA,
      title: 'Kwiaty cięte – dostawa tygodniowa',
      net: 1890,
      vat: '8',
      category: 'Kwiaty cięte (towar)',
      paid: true,
    },
    {
      daysAgo: 12,
      seller: K_PRAD,
      title: 'Energia elektryczna (chłodnia)',
      net: 410,
      vat: '23',
      category: 'Media',
      paid: true,
    },
    {
      daysAgo: 7,
      seller: K_GIELDA,
      title: 'Kwiaty cięte – dostawa tygodniowa',
      net: 2040,
      vat: '8',
      category: 'Kwiaty cięte (towar)',
      paid: false,
      dueDays: 7,
    },
  ],
  offers: [
    {
      daysAgo: 9,
      title: 'Dekoracja kwiatowa ślubu i wesela – 14 czerwca',
      status: 'sent',
      buyer: K_PARA,
      lines: [
        { name: 'Bukiet ślubny', unit: 'szt.', qty: 1, price: 380, vat: '8' },
        { name: 'Butonierki', unit: 'szt.', qty: 6, price: 35, vat: '8' },
        { name: 'Dekoracja kościoła (ławki + ołtarz)', unit: 'kpl.', qty: 1, price: 2400, vat: '8' },
        { name: 'Dekoracja stołu weselnego', unit: 'mb', qty: 30, price: 120, vat: '8' },
        { name: 'Dostawa i montaż dekoracji', unit: 'usł.', qty: 1, price: 350, vat: '23' },
      ],
      notes: 'Kolorystyka: biel i szałwia. Zadatek 30% przy rezerwacji terminu.',
    },
    {
      daysAgo: 4,
      title: 'Abonament kwiatowy dla recepcji hotelu',
      status: 'draft',
      buyer: K_HOTEL,
      lines: [
        { name: 'Abonament kwiatowy do biura (wymiana co tydzień)', unit: 'mies.', qty: 3, price: 690, vat: '8' },
      ],
    },
    {
      daysAgo: 50,
      title: 'Kwiaty na wigilię firmową',
      status: 'accepted',
      buyer: K_BIURO,
      lines: [{ name: 'Stroiki świąteczne na stoły', unit: 'szt.', qty: 12, price: 95, vat: '8' }],
    },
  ],
  protocols: [],
  workers: [
    {
      first: 'Magdalena',
      last: 'Kwiatkowska',
      position: 'Florystka',
      kind: 'employment_contract',
      gross: 5200,
      startDaysAgo: 500,
    },
    {
      first: 'Julia',
      last: 'Sadowska',
      position: 'Florystka (pół etatu)',
      kind: 'employment_contract',
      gross: 2700,
      startDaysAgo: 180,
    },
    {
      first: 'Damian',
      last: 'Rosiński',
      position: 'Kierowca – dostawy',
      kind: 'civil_law',
      hourly: 31,
      startDaysAgo: 100,
      endInDays: 45,
    },
  ],
  vehicles: [
    {
      registration: 'KR 6DEMO',
      make: 'Renault',
      model: 'Kangoo E-Tech',
      year: 2023,
      vin: 'VF1FWDEM000000006',
      fuel: 'electric',
      odometer: 27800,
      inspectionInDays: 210,
      driver: 'Damian Rosiński',
    },
  ],
  policies: [
    {
      number: 'OCD/2026/012077',
      type: 'oc_firm',
      insurer: 'TU Bezpieczna Demo S.A.',
      object: 'OC działalności: kwiaciarnia, dekoracje eventowe i dostawy',
      startDaysAgo: 90,
      premium: 980,
      frequency: 'annual',
      agent: 'Agencja Ubezpieczeń Demo, Anna Polisowa',
    },
    {
      number: 'MAJ/2026/006215',
      type: 'property',
      insurer: 'Ochrona Demo TUiR S.A.',
      object: 'Lokal, chłodnia na kwiaty, wyposażenie',
      startDaysAgo: 330,
      endInDays: 30,
      premium: 1240,
      frequency: 'annual',
      notes: 'Obejmuje awarię chłodni i utratę towaru.',
    },
    {
      number: 'KOM/2026/660418',
      type: 'oc_auto',
      insurer: 'Ochrona Demo TUiR S.A.',
      object: 'Renault Kangoo E-Tech KR 6DEMO',
      vehicle: 0,
      startDaysAgo: 200,
      premium: 1720,
      frequency: 'quarterly',
      agent: 'Agencja Ubezpieczeń Demo, Anna Polisowa',
      notes: 'OC + AC + assistance, ładowanie awaryjne.',
    },
  ],
  bankExtras: [
    { daysAgo: 52, amount: -3980, name: 'ZUS', title: 'Składki ZUS za poprzedni miesiąc' },
    { daysAgo: 22, amount: -4010, name: 'ZUS', title: 'Składki ZUS za poprzedni miesiąc' },
    { daysAgo: 49, amount: -6850, name: 'Wynagrodzenia', title: 'Wypłaty za poprzedni miesiąc' },
    { daysAgo: 19, amount: -6890, name: 'Wynagrodzenia', title: 'Wypłaty za poprzedni miesiąc' },
    { daysAgo: 45, amount: 8420.6, name: 'Terminal płatniczy Demo', title: 'Rozliczenie płatności kartą' },
    { daysAgo: 15, amount: 9135.2, name: 'Terminal płatniczy Demo', title: 'Rozliczenie płatności kartą' },
    { daysAgo: 40, amount: 5600, name: 'Wpłata gotówki', title: 'Wpłata utargu z kasy' },
    { daysAgo: 10, amount: 6100, name: 'Wpłata gotówki', title: 'Wpłata utargu z kasy' },
  ],
  // Bukiety i kwiaty dla klientów w sklepie (8%), osłonki i papier (23%)
  cashReports: [
    { monthsAgo: 3, receipts: 596, gross: { '8': 33860.4, '23': 3120.0 }, register: 'CAO 19882301' },
    { monthsAgo: 2, receipts: 642, gross: { '8': 36215.8, '23': 3384.5 }, register: 'CAO 19882301' },
    { monthsAgo: 1, receipts: 711, gross: { '8': 41930.2, '23': 3962.0 }, register: 'CAO 19882301' },
    { daysAgo: 3, receipts: 22, gross: { '8': 1384.0, '23': 105.0 }, register: 'CAO 19882301' },
    { daysAgo: 2, receipts: 19, gross: { '8': 1176.5, '23': 70.0 }, register: 'CAO 19882301' },
    { daysAgo: 1, receipts: 26, gross: { '8': 1652.0, '23': 140.0 }, register: 'CAO 19882301' },
  ],
}

// SALON BEAUTY / FRYZJER
const S_HURT: DemoParty = {
  name: 'Hurtownia Fryzjersko-Kosmetyczna Lok Demo sp. z o.o.',
  nip: fakeNip(71),
  ...city('ul. Grzebieniowa 12', '00-990', 'Wrocław'),
  email: 'zamowienia@lok-hurt.example.com',
}
const S_KOSM: DemoParty = {
  name: 'Kosmetyki Profesjonalne Demo s.c.',
  nip: fakeNip(72),
  ...city('ul. Kremowa 3', '00-991', 'Wrocław'),
}
const S_NAJEM: DemoParty = {
  name: 'Galeria Pasaż Demo sp. z o.o.',
  nip: fakeNip(73),
  ...city('ul. Handlowa 1', '00-992', 'Wrocław'),
}
const S_PRAD: DemoParty = {
  name: 'Energia Miejska Demo S.A.',
  nip: fakeNip(34),
  ...city('ul. Energetyków 2', '00-973', 'Poznań'),
}
const S_SYSTEM: DemoParty = {
  name: 'Rezerwacje Online Demo sp. z o.o.',
  nip: fakeNip(74),
  ...city('ul. Kalendarzowa 8', '00-993', 'Warszawa'),
}
const S_PRANIE: DemoParty = {
  name: 'Pralnia Ręczników Biała Demo',
  nip: fakeNip(75),
  ...city('ul. Pralnicza 6', '00-994', 'Wrocław'),
}
const S_REKLAMA: DemoParty = {
  name: 'Reklama Lokalna Demo',
  nip: fakeNip(36),
  ...city('ul. Plakatowa 9', '00-975', 'Poznań'),
}

const S_HOTEL: DemoParty = {
  name: 'Hotel Spa Odra Demo sp. z o.o.',
  nip: fakeNip(81),
  ...city('ul. Nadbrzeżna 15', '00-995', 'Wrocław'),
  email: 'spa@odra-hotel.example.com',
}
const S_FIRMA: DemoParty = {
  name: 'Software House Kod Demo sp. z o.o.',
  nip: fakeNip(82),
  ...city('ul. Programistów 9', '00-996', 'Wrocław'),
  email: 'hr@kod-demo.example.com',
}
const S_PANNA: DemoParty = {
  name: 'Aleksandra Przykładowa',
  ...city('ul. Ślubna 2/4', '00-997', 'Wrocław'),
  email: 'ola.przykladowa@example.com',
  phone: '+48 000 700 801',
}

const salon: DemoDataset = {
  company: {
    name: 'Studio Urody Demo Kamila Nowicka',
    nip: fakeNip(4),
    regon: '000000004',
    street: 'ul. Piękna 7',
    postal: '00-998',
    city: 'Wrocław',
    voivodeship: 'dolnośląskie',
    legal_form: 'jdg',
    tax_form: 'skala',
    accounting_records: 'kpir',
    pkd_main: '96.02.Z',
    email: 'rezerwacje@studio-urody-demo.example.com',
    phone: '+48 000 800 900',
    bank: 'Bank Demo S.A.',
  },
  categories: [
    'Kosmetyki do zabiegów',
    'Kosmetyki na sprzedaż',
    'Najem lokalu',
    'Media',
    'System rezerwacji',
    'Pranie ręczników',
    'Reklama',
  ],
  projects: [],
  products: [
    {
      name: 'Strzyżenie damskie z modelowaniem',
      kind: 'service',
      unit: 'usł.',
      price: 120,
      vat: '8',
      category: 'Fryzjer',
    },
    { name: 'Strzyżenie męskie', kind: 'service', unit: 'usł.', price: 65, vat: '8', category: 'Fryzjer' },
    { name: 'Koloryzacja (włosy średnie)', kind: 'service', unit: 'usł.', price: 290, vat: '8', category: 'Fryzjer' },
    { name: 'Balayage', kind: 'service', unit: 'usł.', price: 520, vat: '8', category: 'Fryzjer' },
    { name: 'Manicure hybrydowy', kind: 'service', unit: 'usł.', price: 110, vat: '8', category: 'Paznokcie' },
    { name: 'Pedicure hybrydowy', kind: 'service', unit: 'usł.', price: 140, vat: '8', category: 'Paznokcie' },
    {
      name: 'Oczyszczanie wodorowe twarzy',
      kind: 'service',
      unit: 'usł.',
      price: 220,
      vat: '8',
      category: 'Kosmetyka',
    },
    { name: 'Laminacja brwi z regulacją', kind: 'service', unit: 'usł.', price: 130, vat: '8', category: 'Kosmetyka' },
    { name: 'Makijaż ślubny z próbą', kind: 'service', unit: 'usł.', price: 450, vat: '8', category: 'Ślub' },
    { name: 'Upięcie ślubne z próbą', kind: 'service', unit: 'usł.', price: 400, vat: '8', category: 'Ślub' },
    {
      name: 'Karnet 5 × manicure hybrydowy',
      kind: 'service',
      unit: 'szt.',
      price: 490,
      vat: '8',
      category: 'Karnety i bony',
    },
    {
      name: 'Bon podarunkowy 200 zł',
      kind: 'service',
      unit: 'szt.',
      price: 185.19,
      vat: '8',
      category: 'Karnety i bony',
    },
    {
      name: 'Szampon regenerujący 300 ml',
      kind: 'product',
      unit: 'szt.',
      price: 79,
      vat: '23',
      category: 'Sprzedaż',
      stock: 18,
      minStock: 6,
      purchasePrice: 41,
    },
    {
      name: 'Odżywka bez spłukiwania 150 ml',
      kind: 'product',
      unit: 'szt.',
      price: 69,
      vat: '23',
      category: 'Sprzedaż',
      stock: 4,
      minStock: 6,
      purchasePrice: 34,
    },
    {
      name: 'Farba do włosów 60 ml',
      kind: 'product',
      unit: 'tuba',
      price: 32,
      vat: '23',
      category: 'Zabiegi',
      stock: 46,
      minStock: 30,
      purchasePrice: 17,
    },
    {
      name: 'Lakier hybrydowy 7 ml',
      kind: 'product',
      unit: 'szt.',
      price: 39,
      vat: '23',
      category: 'Zabiegi',
      stock: 62,
      minStock: 20,
      purchasePrice: 18,
    },
    {
      name: 'Rękawiczki nitrylowe (100 szt.)',
      kind: 'product',
      unit: 'op.',
      price: 29,
      vat: '23',
      category: 'Zabiegi',
      stock: 5,
      minStock: 8,
      purchasePrice: 16,
    },
  ],
  sales: [
    {
      daysAgo: 58,
      buyer: S_HOTEL,
      paid: 'paid',
      lines: [
        { name: 'Zabiegi dla gości hotelu (rozliczenie miesięczne)', unit: 'usł.', qty: 34, price: 180, vat: '8' },
      ],
    },
    {
      daysAgo: 28,
      buyer: S_HOTEL,
      paid: 'paid',
      lines: [
        { name: 'Zabiegi dla gości hotelu (rozliczenie miesięczne)', unit: 'usł.', qty: 41, price: 180, vat: '8' },
      ],
    },
    {
      daysAgo: 2,
      buyer: S_HOTEL,
      paid: 'unpaid',
      dueDays: 14,
      lines: [
        { name: 'Zabiegi dla gości hotelu (rozliczenie miesięczne)', unit: 'usł.', qty: 38, price: 180, vat: '8' },
      ],
    },
    {
      daysAgo: 40,
      buyer: S_FIRMA,
      paid: 'paid',
      lines: [{ name: 'Bon podarunkowy 200 zł', unit: 'szt.', qty: 25, price: 185.19, vat: '8' }],
    },
    {
      daysAgo: 12,
      buyer: S_FIRMA,
      paid: 'partial',
      lines: [{ name: 'Dzień urody w biurze: manicure i masaż dłoni', unit: 'usł.', qty: 18, price: 95, vat: '8' }],
    },
    {
      daysAgo: 33,
      buyer: null,
      buyerPerson: 'Aleksandra Przykładowa',
      paid: 'paid',
      method: 'transfer',
      lines: [
        { name: 'Makijaż ślubny z próbą', unit: 'usł.', qty: 1, price: 450, vat: '8' },
        { name: 'Upięcie ślubne z próbą', unit: 'usł.', qty: 1, price: 400, vat: '8' },
      ],
    },
    {
      daysAgo: 6,
      buyer: null,
      buyerPerson: 'Klientka detaliczna',
      paid: 'paid',
      method: 'card',
      lines: [{ name: 'Karnet 5 × manicure hybrydowy', unit: 'szt.', qty: 1, price: 490, vat: '8' }],
    },
  ],
  purchases: [
    {
      daysAgo: 70,
      seller: S_HURT,
      title: 'Farby, oksydanty, rozjaśniacze',
      net: 2140,
      vat: '23',
      category: 'Kosmetyki do zabiegów',
      paid: true,
    },
    {
      daysAgo: 62,
      seller: S_NAJEM,
      title: 'Najem lokalu – miesiąc',
      net: 4800,
      vat: '23',
      category: 'Najem lokalu',
      paid: true,
    },
    {
      daysAgo: 60,
      seller: S_SYSTEM,
      title: 'Abonament systemu rezerwacji online',
      net: 149,
      vat: '23',
      category: 'System rezerwacji',
      paid: true,
    },
    {
      daysAgo: 55,
      seller: S_KOSM,
      title: 'Kosmetyki na sprzedaż (szampony, odżywki)',
      net: 1680,
      vat: '23',
      category: 'Kosmetyki na sprzedaż',
      paid: true,
    },
    {
      daysAgo: 48,
      seller: S_PRANIE,
      title: 'Pranie ręczników i fartuchów',
      net: 390,
      vat: '23',
      category: 'Pranie ręczników',
      paid: true,
    },
    {
      daysAgo: 41,
      seller: S_HURT,
      title: 'Lakiery hybrydowe, frezy, waciki',
      net: 1240,
      vat: '23',
      category: 'Kosmetyki do zabiegów',
      paid: true,
    },
    {
      daysAgo: 32,
      seller: S_NAJEM,
      title: 'Najem lokalu – miesiąc',
      net: 4800,
      vat: '23',
      category: 'Najem lokalu',
      paid: true,
    },
    {
      daysAgo: 30,
      seller: S_SYSTEM,
      title: 'Abonament systemu rezerwacji online',
      net: 149,
      vat: '23',
      category: 'System rezerwacji',
      paid: true,
    },
    { daysAgo: 27, seller: S_PRAD, title: 'Energia elektryczna', net: 620, vat: '23', category: 'Media', paid: true },
    {
      daysAgo: 22,
      seller: S_REKLAMA,
      title: 'Kampania w mediach społecznościowych',
      net: 900,
      vat: '23',
      category: 'Reklama',
      paid: true,
    },
    {
      daysAgo: 16,
      seller: S_HURT,
      title: 'Farby i pielęgnacja – zamówienie miesięczne',
      net: 2310,
      vat: '23',
      category: 'Kosmetyki do zabiegów',
      paid: true,
    },
    {
      daysAgo: 3,
      seller: S_NAJEM,
      title: 'Najem lokalu – miesiąc',
      net: 4800,
      vat: '23',
      category: 'Najem lokalu',
      paid: false,
      review: 'new',
      dueDays: 10,
    },
    {
      daysAgo: 1,
      seller: S_KOSM,
      title: 'Kosmetyki na sprzedaż – zamówienie świąteczne',
      net: 2950,
      vat: '23',
      category: 'Kosmetyki na sprzedaż',
      paid: false,
      review: 'new',
      dueDays: 14,
    },
  ],
  offers: [
    {
      daysAgo: 10,
      title: 'Pakiet ślubny: włosy i makijaż panny młodej i świadkowych',
      status: 'sent',
      buyer: S_PANNA,
      lines: [
        { name: 'Makijaż ślubny z próbą', unit: 'usł.', qty: 1, price: 450, vat: '8' },
        { name: 'Upięcie ślubne z próbą', unit: 'usł.', qty: 1, price: 400, vat: '8' },
        { name: 'Makijaż okolicznościowy (świadkowe, mama)', unit: 'usł.', qty: 3, price: 220, vat: '8' },
        { name: 'Dojazd do domu panny młodej', unit: 'usł.', qty: 1, price: 150, vat: '8' },
      ],
      notes: 'Rezerwacja terminu po wpłacie zadatku 300 zł. Próba makijażu i fryzury 3–4 tygodnie przed ślubem.',
    },
    {
      daysAgo: 5,
      title: 'Bony świąteczne dla pracowników',
      status: 'draft',
      buyer: S_FIRMA,
      lines: [{ name: 'Bon podarunkowy 200 zł', unit: 'szt.', qty: 40, price: 185.19, vat: '8' }],
      notes: 'Bony ważne 6 miesięcy, do wykorzystania na wszystkie usługi.',
    },
    {
      daysAgo: 45,
      title: 'Strefa urody dla gości hotelu',
      status: 'accepted',
      buyer: S_HOTEL,
      lines: [{ name: 'Zabiegi dla gości hotelu (stawka za zabieg)', unit: 'usł.', qty: 40, price: 180, vat: '8' }],
    },
  ],
  protocols: [],
  workers: [
    {
      first: 'Weronika',
      last: 'Lis',
      position: 'Stylistka fryzur',
      kind: 'employment_contract',
      gross: 5400,
      startDaysAgo: 640,
    },
    {
      first: 'Patrycja',
      last: 'Mazur',
      position: 'Stylistka paznokci',
      kind: 'employment_contract',
      gross: 4800,
      startDaysAgo: 380,
    },
    {
      first: 'Daria',
      last: 'Kowalczyk',
      position: 'Kosmetolożka',
      kind: 'employment_contract',
      gross: 5100,
      startDaysAgo: 260,
    },
    {
      first: 'Oliwia',
      last: 'Pawlak',
      position: 'Recepcja (weekendy)',
      kind: 'civil_law',
      hourly: 30.5,
      startDaysAgo: 80,
      endInDays: 100,
    },
  ],
  vehicles: [
    {
      registration: 'DW 7DEMO',
      make: 'Toyota',
      model: 'Yaris',
      year: 2022,
      vin: 'VNKDEM00000000007',
      fuel: 'petrol',
      odometer: 41200,
      inspectionInDays: 75,
      driver: 'Kamila Nowicka',
    },
  ],
  policies: [
    {
      number: 'OCD/2026/015530',
      type: 'oc_firm',
      insurer: 'TU Bezpieczna Demo S.A.',
      object: 'OC działalności: salon fryzjerski i kosmetyczny, w tym zabiegi na skórze',
      startDaysAgo: 140,
      premium: 860,
      frequency: 'annual',
      agent: 'Agencja Ubezpieczeń Demo, Anna Polisowa',
      notes: 'Obejmuje szkody po zabiegach (np. reakcja alergiczna na farbę).',
    },
    {
      number: 'MAJ/2026/007842',
      type: 'property',
      insurer: 'Ochrona Demo TUiR S.A.',
      object: 'Wyposażenie salonu: fotele, myjki, lampy, sprzęt kosmetyczny',
      startDaysAgo: 345,
      endInDays: 20,
      premium: 940,
      frequency: 'annual',
    },
    {
      number: 'KOM/2026/701266',
      type: 'oc_auto',
      insurer: 'TU Bezpieczna Demo S.A.',
      object: 'Toyota Yaris DW 7DEMO',
      vehicle: 0,
      startDaysAgo: 180,
      premium: 1260,
      frequency: 'annual',
      agent: 'Agencja Ubezpieczeń Demo, Anna Polisowa',
      notes: 'OC + AC, dojazdy do klientek (śluby).',
    },
  ],
  bankExtras: [
    { daysAgo: 52, amount: -5120, name: 'ZUS', title: 'Składki ZUS za poprzedni miesiąc' },
    { daysAgo: 22, amount: -5160, name: 'ZUS', title: 'Składki ZUS za poprzedni miesiąc' },
    { daysAgo: 49, amount: -11480, name: 'Wynagrodzenia', title: 'Wypłaty za poprzedni miesiąc' },
    { daysAgo: 19, amount: -11620, name: 'Wynagrodzenia', title: 'Wypłaty za poprzedni miesiąc' },
    { daysAgo: 46, amount: 14280.4, name: 'Terminal płatniczy Demo', title: 'Rozliczenie płatności kartą' },
    { daysAgo: 16, amount: 15912.8, name: 'Terminal płatniczy Demo', title: 'Rozliczenie płatności kartą' },
    { daysAgo: 38, amount: 4200, name: 'Wpłata gotówki', title: 'Wpłata utargu z kasy' },
    { daysAgo: 8, amount: 3900, name: 'Wpłata gotówki', title: 'Wpłata utargu z kasy' },
  ],
  // Usługi dla klientek indywidualnych (8%) i kosmetyki na sprzedaż (23%): paragony z kasy
  cashReports: [
    { monthsAgo: 3, receipts: 512, gross: { '8': 52340.0, '23': 3880.0 }, register: 'BFC 22015873' },
    { monthsAgo: 2, receipts: 548, gross: { '8': 55910.5, '23': 4215.0 }, register: 'BFC 22015873' },
    { monthsAgo: 1, receipts: 603, gross: { '8': 61270.0, '23': 5102.0 }, register: 'BFC 22015873' },
    { daysAgo: 3, receipts: 21, gross: { '8': 2340.0, '23': 158.0 }, register: 'BFC 22015873' },
    { daysAgo: 2, receipts: 25, gross: { '8': 2815.0, '23': 237.0 }, register: 'BFC 22015873' },
    { daysAgo: 1, receipts: 19, gross: { '8': 2090.0, '23': 79.0 }, register: 'BFC 22015873' },
  ],
}

// FIRMA TRANSPORTOWA
const T_PALIWO: DemoParty = {
  name: 'Sieć Stacji Diesel Demo S.A.',
  nip: fakeNip(91),
  ...city('al. Kierowców 200', '00-910', 'Warszawa'),
  email: 'karty@diesel-demo.example.com',
}
const T_OPONY: DemoParty = {
  name: 'Opony Ciężarowe Demo sp. z o.o.',
  nip: fakeNip(92),
  ...city('ul. Bieżnikowa 4', '00-911', 'Piotrków Trybunalski'),
}
const T_SERWIS: DemoParty = {
  name: 'Serwis Truck Demo sp. z o.o.',
  nip: fakeNip(93),
  ...city('ul. Warsztatowa 18', '00-912', 'Piotrków Trybunalski'),
}
const T_LEASING: DemoParty = {
  name: 'Leasing Pojazdów Demo sp. z o.o.',
  nip: fakeNip(19),
  ...city('ul. Ratalna 12', '00-958', 'Warszawa'),
}
const T_MYTO: DemoParty = {
  name: 'Operator Opłat Drogowych Demo S.A.',
  nip: fakeNip(94),
  ...city('ul. Autostradowa 1', '00-913', 'Warszawa'),
}
const T_GPS: DemoParty = {
  name: 'Telematyka Flot Demo sp. z o.o.',
  nip: fakeNip(95),
  ...city('ul. Satelitarna 7', '00-914', 'Łódź'),
}
const T_BAZA: DemoParty = {
  name: 'Plac Parkingowy Demo',
  nip: fakeNip(96),
  ...city('ul. Postojowa 2', '00-915', 'Piotrków Trybunalski'),
}
const T_BIURO: DemoParty = {
  name: 'Biuro Rachunkowe Liczydło sp. z o.o.',
  nip: fakeNip(18),
  ...city('ul. Bilansowa 3', '00-957', 'Łódź'),
}

const T_SPED: DemoParty = {
  name: 'Spedycja Szybki Ładunek Demo sp. z o.o.',
  nip: fakeNip(97),
  ...city('ul. Spedytorów 5', '00-916', 'Łódź'),
  email: 'zlecenia@szybki-ladunek.example.com',
}
const T_MEBLE: DemoParty = {
  name: 'Fabryka Mebli Dębowy Demo sp. z o.o.',
  nip: fakeNip(98),
  ...city('ul. Stolarska 30', '00-917', 'Radomsko'),
  email: 'logistyka@debowy.example.com',
}
const T_MARKET: DemoParty = {
  name: 'Centrum Dystrybucji Market Demo sp. z o.o.',
  nip: fakeNip(99),
  ...city('ul. Logistyczna 100', '00-918', 'Stryków'),
  email: 'transport@market-demo.example.com',
}

const transport: DemoDataset = {
  company: {
    name: 'TransRoad Demo sp. z o.o.',
    nip: fakeNip(5),
    regon: '000000005',
    street: 'ul. Transportowa 21',
    postal: '00-919',
    city: 'Piotrków Trybunalski',
    voivodeship: 'łódzkie',
    legal_form: 'spolka_zoo',
    tax_form: 'cit_9',
    accounting_records: 'pelna_ksiegowosc',
    pkd_main: '49.41.Z',
    email: 'dyspozytor@transroad-demo.example.com',
    phone: '+48 000 900 100',
    bank: 'Bank Demo S.A.',
  },
  categories: [
    'Paliwo',
    'Opłaty drogowe',
    'Serwis i naprawy',
    'Opony',
    'Leasing aut',
    'Ubezpieczenia',
    'Telematyka (GPS)',
    'Parking i baza',
    'Księgowość',
  ],
  projects: [],
  products: [
    {
      name: 'Transport krajowy – całopojazdowy (stawka za km)',
      kind: 'service',
      unit: 'km',
      price: 4.9,
      vat: '23',
      category: 'Transport',
    },
    {
      name: 'Transport krajowy – bus do 3,5 t (stawka za km)',
      kind: 'service',
      unit: 'km',
      price: 2.8,
      vat: '23',
      category: 'Transport',
    },
    {
      name: 'Postój pojazdu ponad 24 h',
      kind: 'service',
      unit: 'doba',
      price: 450,
      vat: '23',
      category: 'Opłaty dodatkowe',
    },
    {
      name: 'Załadunek / rozładunek dodatkowy',
      kind: 'service',
      unit: 'szt.',
      price: 150,
      vat: '23',
      category: 'Opłaty dodatkowe',
    },
    { name: 'Dopłata paliwowa', kind: 'service', unit: 'kurs', price: 120, vat: '23', category: 'Opłaty dodatkowe' },
    {
      name: 'AdBlue 10 l',
      kind: 'product',
      unit: 'kanister',
      price: 45,
      vat: '23',
      category: 'Materiały eksploatacyjne',
      stock: 14,
      minStock: 10,
      purchasePrice: 29,
    },
    {
      name: 'Olej silnikowy 15W-40 20 l',
      kind: 'product',
      unit: 'kanister',
      price: 420,
      vat: '23',
      category: 'Materiały eksploatacyjne',
      stock: 3,
      minStock: 4,
      purchasePrice: 298,
    },
    {
      name: 'Pasy transportowe 50 mm',
      kind: 'product',
      unit: 'szt.',
      price: 38,
      vat: '23',
      category: 'Wyposażenie',
      stock: 36,
      minStock: 20,
      purchasePrice: 19,
    },
  ],
  sales: [
    {
      daysAgo: 61,
      buyer: T_SPED,
      paid: 'paid',
      lines: [
        { name: 'Transport Łódź – Gdańsk, zlecenie SL/2026/0912', unit: 'km', qty: 345, price: 4.9, vat: '23' },
        { name: 'Transport Gdańsk – Poznań, zlecenie SL/2026/0915', unit: 'km', qty: 300, price: 4.9, vat: '23' },
      ],
    },
    {
      daysAgo: 31,
      buyer: T_SPED,
      paid: 'paid',
      lines: [
        { name: 'Transport Łódź – Szczecin, zlecenie SL/2026/1011', unit: 'km', qty: 470, price: 4.9, vat: '23' },
        { name: 'Postój pojazdu ponad 24 h', unit: 'doba', qty: 1, price: 450, vat: '23' },
      ],
    },
    {
      daysAgo: 4,
      buyer: T_SPED,
      paid: 'unpaid',
      dueDays: 60,
      lines: [
        { name: 'Transport Łódź – Wrocław, zlecenie SL/2026/1107', unit: 'km', qty: 220, price: 4.9, vat: '23' },
        { name: 'Transport Wrocław – Katowice, zlecenie SL/2026/1109', unit: 'km', qty: 200, price: 4.9, vat: '23' },
      ],
    },
    {
      daysAgo: 52,
      buyer: T_MEBLE,
      paid: 'paid',
      lines: [
        { name: 'Przewóz mebli Radomsko – Warszawa (8 kursów)', unit: 'kurs', qty: 8, price: 1350, vat: '23' },
        { name: 'Załadunek / rozładunek dodatkowy', unit: 'szt.', qty: 4, price: 150, vat: '23' },
      ],
    },
    {
      daysAgo: 22,
      buyer: T_MEBLE,
      paid: 'partial',
      dueDays: 30,
      lines: [
        { name: 'Przewóz mebli Radomsko – Warszawa (10 kursów)', unit: 'kurs', qty: 10, price: 1350, vat: '23' },
        { name: 'Dopłata paliwowa', unit: 'kurs', qty: 10, price: 120, vat: '23' },
      ],
    },
    {
      daysAgo: 45,
      buyer: T_MARKET,
      paid: 'paid',
      lines: [
        { name: 'Dostawy do sklepów – trasa Stryków – Łódź (bus)', unit: 'km', qty: 2600, price: 2.8, vat: '23' },
      ],
    },
    {
      daysAgo: 15,
      buyer: T_MARKET,
      paid: 'unpaid',
      dueDays: 45,
      lines: [
        { name: 'Dostawy do sklepów – trasa Stryków – Łódź (bus)', unit: 'km', qty: 2840, price: 2.8, vat: '23' },
      ],
    },
    {
      daysAgo: 1,
      buyer: T_MARKET,
      paid: 'unpaid',
      draft: true,
      lines: [
        { name: 'Dostawy do sklepów – trasa Stryków – Łódź (bus)', unit: 'km', qty: 1200, price: 2.8, vat: '23' },
      ],
    },
  ],
  purchases: [
    {
      daysAgo: 65,
      seller: T_PALIWO,
      title: 'Paliwo – karty flotowe (3 auta)',
      net: 18640,
      vat: '23',
      category: 'Paliwo',
      paid: true,
    },
    {
      daysAgo: 64,
      seller: T_MYTO,
      title: 'Opłaty drogowe e-myto – miesiąc',
      net: 3920,
      vat: '23',
      category: 'Opłaty drogowe',
      paid: true,
    },
    {
      daysAgo: 60,
      seller: T_LEASING,
      title: 'Raty leasingowe – DAF XF i Volvo FH',
      net: 14200,
      vat: '23',
      category: 'Leasing aut',
      paid: true,
    },
    {
      daysAgo: 58,
      seller: T_GPS,
      title: 'Lokalizatory GPS i tachograf online – abonament',
      net: 357,
      vat: '23',
      category: 'Telematyka (GPS)',
      paid: true,
    },
    {
      daysAgo: 56,
      seller: T_BAZA,
      title: 'Parking dla zestawów – miesiąc',
      net: 900,
      vat: '23',
      category: 'Parking i baza',
      paid: true,
    },
    {
      daysAgo: 55,
      seller: T_BIURO,
      title: 'Usługi księgowe i kadry kierowców',
      net: 1900,
      vat: '23',
      category: 'Księgowość',
      paid: true,
    },
    {
      daysAgo: 47,
      seller: T_SERWIS,
      title: 'Przegląd okresowy i wymiana klocków – DAF XF',
      net: 4380,
      vat: '23',
      category: 'Serwis i naprawy',
      paid: true,
    },
    {
      daysAgo: 35,
      seller: T_PALIWO,
      title: 'Paliwo – karty flotowe (3 auta)',
      net: 19870,
      vat: '23',
      category: 'Paliwo',
      paid: true,
    },
    {
      daysAgo: 34,
      seller: T_MYTO,
      title: 'Opłaty drogowe e-myto – miesiąc',
      net: 4105,
      vat: '23',
      category: 'Opłaty drogowe',
      paid: true,
    },
    {
      daysAgo: 30,
      seller: T_LEASING,
      title: 'Raty leasingowe – DAF XF i Volvo FH',
      net: 14200,
      vat: '23',
      category: 'Leasing aut',
      paid: true,
    },
    {
      daysAgo: 26,
      seller: T_OPONY,
      title: 'Opony zimowe – oś napędowa Volvo FH (4 szt.)',
      net: 6960,
      vat: '23',
      category: 'Opony',
      paid: true,
    },
    {
      daysAgo: 25,
      seller: T_BIURO,
      title: 'Usługi księgowe i kadry kierowców',
      net: 1900,
      vat: '23',
      category: 'Księgowość',
      paid: true,
    },
    {
      daysAgo: 6,
      seller: T_PALIWO,
      title: 'Paliwo – karty flotowe (3 auta)',
      net: 17420,
      vat: '23',
      category: 'Paliwo',
      paid: false,
      review: 'new',
      dueDays: 14,
    },
    {
      daysAgo: 3,
      seller: T_SERWIS,
      title: 'Naprawa układu chłodzenia – Iveco Daily',
      net: 2740,
      vat: '23',
      category: 'Serwis i naprawy',
      paid: false,
      review: 'new',
      dueDays: 14,
    },
  ],
  offers: [
    {
      daysAgo: 7,
      title: 'Stała obsługa trasy Radomsko – Poznań (2 kursy tygodniowo)',
      status: 'sent',
      buyer: T_MEBLE,
      lines: [
        { name: 'Transport krajowy – całopojazdowy (stawka za km)', unit: 'km', qty: 2400, price: 4.9, vat: '23' },
        { name: 'Załadunek / rozładunek dodatkowy', unit: 'szt.', qty: 8, price: 150, vat: '23' },
      ],
      notes: 'Stawka za miesiąc przy 8 kursach. Naczepa firanka 13,6 m, 33 palety. Termin płatności 30 dni.',
    },
    {
      daysAgo: 2,
      title: 'Dostawy świąteczne – dodatkowy bus',
      status: 'draft',
      buyer: T_MARKET,
      lines: [
        { name: 'Transport krajowy – bus do 3,5 t (stawka za km)', unit: 'km', qty: 3000, price: 2.8, vat: '23' },
      ],
    },
    {
      daysAgo: 90,
      title: 'Obsługa zleceń spedycyjnych – stawka ramowa',
      status: 'accepted',
      buyer: T_SPED,
      lines: [
        { name: 'Transport krajowy – całopojazdowy (stawka za km)', unit: 'km', qty: 1000, price: 4.9, vat: '23' },
      ],
    },
  ],
  protocols: [],
  workers: [
    {
      first: 'Robert',
      last: 'Kamiński',
      position: 'Kierowca C+E',
      kind: 'employment_contract',
      gross: 7400,
      startDaysAgo: 820,
    },
    {
      first: 'Sławomir',
      last: 'Jankowski',
      position: 'Kierowca C+E',
      kind: 'employment_contract',
      gross: 7200,
      startDaysAgo: 540,
    },
    {
      first: 'Łukasz',
      last: 'Wróbel',
      position: 'Kierowca kat. B (bus)',
      kind: 'employment_contract',
      gross: 5300,
      startDaysAgo: 310,
    },
    {
      first: 'Agnieszka',
      last: 'Stępień',
      position: 'Dyspozytorka',
      kind: 'employment_contract',
      gross: 6100,
      startDaysAgo: 450,
    },
    {
      first: 'Tomasz',
      last: 'Górski',
      position: 'Kierowca na zastępstwa',
      kind: 'civil_law',
      hourly: 40,
      startDaysAgo: 60,
      endInDays: 30,
    },
  ],
  vehicles: [
    {
      registration: 'EPI 1DEMO',
      make: 'DAF',
      model: 'XF 480',
      year: 2022,
      vin: 'XLRDEM00000000008',
      fuel: 'diesel',
      odometer: 312400,
      inspectionInDays: 19,
      driver: 'Robert Kamiński',
    },
    {
      registration: 'EPI 2DEMO',
      make: 'Volvo',
      model: 'FH 500',
      year: 2021,
      vin: 'YV2DEM00000000009',
      fuel: 'diesel',
      odometer: 418900,
      inspectionInDays: 120,
      driver: 'Sławomir Jankowski',
    },
    {
      registration: 'EPI 3DEMO',
      make: 'Iveco',
      model: 'Daily 35S',
      year: 2023,
      vin: 'ZCFDEM00000000010',
      fuel: 'diesel',
      odometer: 98700,
      inspectionInDays: 240,
      driver: 'Łukasz Wróbel',
    },
  ],
  policies: [
    {
      number: 'OCP/2026/003318',
      type: 'oc_firm',
      insurer: 'TU Bezpieczna Demo S.A.',
      object: 'OC przewoźnika drogowego (OCP), suma 200 000 EUR na zdarzenie',
      startDaysAgo: 160,
      premium: 5400,
      frequency: 'quarterly',
      agent: 'Agencja Ubezpieczeń Demo, Anna Polisowa',
      notes: 'Wymagane przez spedycje przy każdym zleceniu, warto mieć skan pod ręką.',
    },
    {
      number: 'KOM/2026/880101',
      type: 'oc_auto',
      insurer: 'TU Bezpieczna Demo S.A.',
      object: 'DAF XF 480 EPI 1DEMO + naczepa',
      vehicle: 0,
      startDaysAgo: 348,
      endInDays: 17,
      premium: 9800,
      frequency: 'quarterly',
      agent: 'Agencja Ubezpieczeń Demo, Anna Polisowa',
      notes: 'OC + AC + assistance Europa.',
    },
    {
      number: 'KOM/2026/880102',
      type: 'oc_auto',
      insurer: 'Ochrona Demo TUiR S.A.',
      object: 'Volvo FH 500 EPI 2DEMO + naczepa',
      vehicle: 1,
      startDaysAgo: 200,
      premium: 10400,
      frequency: 'quarterly',
    },
    {
      number: 'KOM/2026/880103',
      type: 'oc_auto',
      insurer: 'Ochrona Demo TUiR S.A.',
      object: 'Iveco Daily EPI 3DEMO',
      vehicle: 2,
      startDaysAgo: 90,
      premium: 3100,
      frequency: 'annual',
      agent: 'Agencja Ubezpieczeń Demo, Anna Polisowa',
    },
  ],
  bankExtras: [
    { daysAgo: 52, amount: -11840, name: 'ZUS', title: 'Składki ZUS za poprzedni miesiąc' },
    { daysAgo: 22, amount: -11920, name: 'ZUS', title: 'Składki ZUS za poprzedni miesiąc' },
    { daysAgo: 52, amount: -2980, name: 'Urząd Skarbowy', title: 'PIT-4 zaliczki pracowników' },
    { daysAgo: 22, amount: -3010, name: 'Urząd Skarbowy', title: 'PIT-4 zaliczki pracowników' },
    { daysAgo: 49, amount: -26840, name: 'Wynagrodzenia', title: 'Wypłaty i diety kierowców za poprzedni miesiąc' },
    { daysAgo: 19, amount: -27310, name: 'Wynagrodzenia', title: 'Wypłaty i diety kierowców za poprzedni miesiąc' },
    { daysAgo: 30, amount: -49, name: 'Bank Demo S.A.', title: 'Opłata za prowadzenie rachunku' },
    { daysAgo: 0, amount: -49, name: 'Bank Demo S.A.', title: 'Opłata za prowadzenie rachunku' },
  ],
}

// BIURO PODRÓŻY (agent turystyczny, PKD 79.11.A)
// Kategorie kosztów nie są wpisane ręcznie: przy tworzeniu demo dobiera je PKD (zestaw „turystyka”).
const P_TOUR1: DemoParty = {
  name: 'Touroperator Lazurowe Wybrzeże Demo sp. z o.o.',
  nip: fakeNip(101),
  ...city('ul. Wakacyjna 10', '00-920', 'Warszawa'),
  email: 'agenci@lazurowe-demo.example.com',
}
const P_TOUR2: DemoParty = {
  name: 'Góry i Jeziora Travel Demo S.A.',
  nip: fakeNip(102),
  ...city('ul. Turystyczna 44', '00-921', 'Katowice'),
  email: 'rozliczenia@gory-jeziora.example.com',
}
const P_AUTOKAR: DemoParty = {
  name: 'Autokary Podróżnik Demo sp. z o.o.',
  nip: fakeNip(103),
  ...city('ul. Dworcowa 3', '00-922', 'Gdańsk'),
}
const P_HOTEL: DemoParty = {
  name: 'Hotel Nad Zatoką Demo sp. z o.o.',
  nip: fakeNip(104),
  ...city('ul. Plażowa 1', '00-923', 'Sopot'),
}
const P_UBEZP: DemoParty = {
  name: 'Ubezpieczenia w Podróży Demo TU S.A.',
  nip: fakeNip(105),
  ...city('ul. Polisowa 8', '00-924', 'Warszawa'),
}
const P_SYSTEM: DemoParty = {
  name: 'Rezerwacje Online Demo sp. z o.o.',
  nip: fakeNip(106),
  ...city('ul. Serwerowa 2', '00-925', 'Wrocław'),
}
const P_DRUK: DemoParty = {
  name: 'Drukarnia Katalogów Demo s.c.',
  nip: fakeNip(107),
  ...city('ul. Papiernicza 5', '00-926', 'Gdańsk'),
}
const P_NAJEM: DemoParty = {
  name: 'Galeria Bałtycka Nieruchomości Demo sp. z o.o.',
  nip: fakeNip(108),
  ...city('ul. Handlowa 20', '00-927', 'Gdańsk'),
}
const P_TEL: DemoParty = {
  name: 'Telefonia Komórkowa Demo S.A.',
  nip: fakeNip(17),
  ...city('ul. Antenowa 1', '00-956', 'Warszawa'),
}
const P_BIURO: DemoParty = {
  name: 'Biuro Rachunkowe Liczydło sp. z o.o.',
  nip: fakeNip(18),
  ...city('ul. Bilansowa 3', '00-957', 'Łódź'),
}

const P_FIRMA: DemoParty = {
  name: 'Bursztyn IT Demo sp. z o.o.',
  nip: fakeNip(110),
  ...city('ul. Programistów 12', '00-929', 'Gdynia'),
  email: 'hr@bursztyn-it.example.com',
}
const P_SZKOLA: DemoParty = {
  name: 'Szkoła Podstawowa nr 7 Demo w Gdańsku',
  nip: fakeNip(111),
  ...city('ul. Szkolna 7', '00-930', 'Gdańsk'),
  email: 'sekretariat@sp7-demo.example.com',
}

const turystyka: DemoDataset = {
  company: {
    name: 'Biuro Podróży Słoneczny Szlak Demo Marta Wiśniewska',
    nip: fakeNip(6),
    regon: '000000006',
    street: 'ul. Długa 15/1',
    postal: '00-931',
    city: 'Gdańsk',
    voivodeship: 'pomorskie',
    legal_form: 'jdg',
    tax_form: 'liniowy',
    accounting_records: 'kpir',
    pkd_main: '79.11.A',
    email: 'rezerwacje@slonecznyszlak-demo.example.com',
    phone: '+48 000 790 110',
    bank: 'Bank Demo S.A.',
  },
  categories: [],
  categoriesFromPkd: true,
  projects: [],
  products: [
    {
      name: 'Prowizja agencyjna od sprzedaży imprez turystycznych',
      kind: 'service',
      unit: 'usł.',
      price: 1,
      vat: '23',
      category: 'Prowizje',
      description: 'Fakturowana organizatorowi turystyki za sprzedane imprezy',
    },
    {
      name: 'Opłata rezerwacyjna (bilet lotniczy)',
      kind: 'service',
      unit: 'szt.',
      price: 60,
      vat: '23',
      category: 'Opłaty serwisowe',
    },
    {
      name: 'Organizacja wyjazdu firmowego – usługa agenta',
      kind: 'service',
      unit: 'os.',
      price: 85,
      vat: '23',
      category: 'Wyjazdy firmowe',
    },
    {
      name: 'Przygotowanie wycieczki szkolnej – usługa agenta',
      kind: 'service',
      unit: 'os.',
      price: 35,
      vat: '23',
      category: 'Wycieczki szkolne',
    },
    {
      name: 'Wiza i dokumenty podróży – pomoc w załatwieniu',
      kind: 'service',
      unit: 'szt.',
      price: 120,
      vat: '23',
      category: 'Opłaty serwisowe',
    },
    {
      name: 'Przewodnik po Polsce – katalog',
      kind: 'product',
      unit: 'szt.',
      price: 32,
      vat: '5',
      category: 'Akcesoria',
      stock: 40,
      minStock: 10,
      purchasePrice: 18,
    },
    {
      name: 'Poduszka podróżna',
      kind: 'product',
      unit: 'szt.',
      price: 45,
      vat: '23',
      category: 'Akcesoria',
      stock: 6,
      minStock: 10,
      purchasePrice: 22,
    },
    {
      name: 'Adapter do gniazdek uniwersalny',
      kind: 'product',
      unit: 'szt.',
      price: 39,
      vat: '23',
      category: 'Akcesoria',
      stock: 18,
      minStock: 8,
      purchasePrice: 17,
    },
  ],
  sales: [
    // Prowizje od touroperatorów (co miesiąc)
    {
      daysAgo: 60,
      buyer: P_TOUR1,
      paid: 'paid',
      lines: [
        { name: 'Prowizja agencyjna – sprzedaż imprez (14 rezerwacji)', unit: 'usł.', qty: 1, price: 7840, vat: '23' },
      ],
    },
    {
      daysAgo: 30,
      buyer: P_TOUR1,
      paid: 'paid',
      lines: [
        { name: 'Prowizja agencyjna – sprzedaż imprez (9 rezerwacji)', unit: 'usł.', qty: 1, price: 5210, vat: '23' },
      ],
    },
    {
      daysAgo: 2,
      buyer: P_TOUR1,
      paid: 'unpaid',
      dueDays: 21,
      lines: [
        {
          name: 'Prowizja agencyjna – sprzedaż imprez (17 rezerwacji, oferty zimowe)',
          unit: 'usł.',
          qty: 1,
          price: 9460,
          vat: '23',
        },
      ],
    },
    {
      daysAgo: 58,
      buyer: P_TOUR2,
      paid: 'paid',
      lines: [
        { name: 'Prowizja agencyjna – wyjazdy górskie (6 rezerwacji)', unit: 'usł.', qty: 1, price: 2380, vat: '23' },
      ],
    },
    {
      daysAgo: 28,
      buyer: P_TOUR2,
      paid: 'partial',
      dueDays: 30,
      lines: [
        { name: 'Prowizja agencyjna – ferie zimowe (11 rezerwacji)', unit: 'usł.', qty: 1, price: 4120, vat: '23' },
      ],
    },
    // Wyjazd integracyjny i wycieczka szkolna (usługa agenta)
    {
      daysAgo: 40,
      buyer: P_FIRMA,
      paid: 'paid',
      lines: [
        { name: 'Organizacja wyjazdu integracyjnego – Zakopane, 42 os.', unit: 'os.', qty: 42, price: 85, vat: '23' },
      ],
    },
    {
      daysAgo: 12,
      buyer: P_SZKOLA,
      paid: 'unpaid',
      dueDays: 14,
      lines: [
        {
          name: 'Przygotowanie wycieczki szkolnej – Kraków i Wieliczka, 48 os.',
          unit: 'os.',
          qty: 48,
          price: 35,
          vat: '23',
        },
      ],
    },
    // Klienci indywidualni
    {
      daysAgo: 33,
      buyer: null,
      buyerPerson: 'Katarzyna Przykładowa',
      paid: 'paid',
      method: 'card',
      lines: [{ name: 'Opłata rezerwacyjna (bilet lotniczy)', unit: 'szt.', qty: 4, price: 60, vat: '23' }],
    },
    {
      daysAgo: 16,
      buyer: null,
      buyerPerson: 'Paweł Testowy',
      paid: 'paid',
      method: 'cash',
      lines: [
        { name: 'Wiza i dokumenty podróży – pomoc w załatwieniu', unit: 'szt.', qty: 2, price: 120, vat: '23' },
        { name: 'Adapter do gniazdek uniwersalny', unit: 'szt.', qty: 2, price: 39, vat: '23' },
      ],
    },
    {
      daysAgo: 1,
      buyer: P_FIRMA,
      paid: 'unpaid',
      draft: true,
      lines: [{ name: 'Organizacja wyjazdu firmowego – Malta, 18 os.', unit: 'os.', qty: 18, price: 85, vat: '23' }],
    },
  ],
  purchases: [
    {
      daysAgo: 62,
      seller: P_NAJEM,
      title: 'Najem lokalu biura w galerii – miesiąc',
      net: 4200,
      vat: '23',
      category: 'Najem i leasing',
      paid: true,
    },
    {
      daysAgo: 60,
      seller: P_SYSTEM,
      title: 'System rezerwacyjny – abonament i opłaty za rezerwacje',
      net: 890,
      vat: '23',
      category: 'Systemy rezerwacyjne i prowizje',
      paid: true,
    },
    {
      daysAgo: 57,
      seller: P_TEL,
      title: 'Abonament telefoniczny i internet',
      net: 249,
      vat: '23',
      category: 'Media i telekomunikacja',
      paid: true,
    },
    {
      daysAgo: 55,
      seller: P_BIURO,
      title: 'Usługi księgowe i kadry',
      net: 900,
      vat: '23',
      category: 'Księgowość i usługi prawne',
      paid: true,
    },
    {
      daysAgo: 48,
      seller: P_DRUK,
      title: 'Katalogi „Zima 2026/27” – 2000 szt.',
      net: 3600,
      vat: '23',
      category: 'Katalogi i materiały reklamowe',
      paid: true,
    },
    {
      daysAgo: 44,
      seller: P_AUTOKAR,
      title: 'Autokar Gdynia – Zakopane – Gdynia, wyjazd Bursztyn IT',
      net: 9800,
      vat: '8',
      category: 'Bilety lotnicze, autokarowe i promowe',
      paid: true,
    },
    {
      daysAgo: 43,
      seller: P_HOTEL,
      title: 'Noclegi z wyżywieniem – wyjazd integracyjny 42 os.',
      net: 24150,
      vat: '8',
      category: 'Noclegi i wyżywienie dla klientów',
      paid: true,
    },
    {
      daysAgo: 42,
      seller: P_UBEZP,
      title: 'Ubezpieczenie KL i NNW uczestników – 42 os.',
      net: 1260,
      vat: 'zw',
      category: 'Ubezpieczenia podróżne klientów',
      paid: true,
    },
    {
      daysAgo: 32,
      seller: P_NAJEM,
      title: 'Najem lokalu biura w galerii – miesiąc',
      net: 4200,
      vat: '23',
      category: 'Najem i leasing',
      paid: true,
    },
    {
      daysAgo: 30,
      seller: P_SYSTEM,
      title: 'System rezerwacyjny – abonament i opłaty za rezerwacje',
      net: 940,
      vat: '23',
      category: 'Systemy rezerwacyjne i prowizje',
      paid: true,
    },
    {
      daysAgo: 27,
      seller: P_TEL,
      title: 'Abonament telefoniczny i internet',
      net: 249,
      vat: '23',
      category: 'Media i telekomunikacja',
      paid: true,
    },
    {
      daysAgo: 25,
      seller: P_BIURO,
      title: 'Usługi księgowe i kadry',
      net: 900,
      vat: '23',
      category: 'Księgowość i usługi prawne',
      paid: true,
    },
    {
      daysAgo: 20,
      seller: P_TOUR2,
      title: 'Wyjazd studyjny dla agentów – Tatry (2 os.)',
      net: 1100,
      vat: '23',
      category: 'Wyjazdy studyjne (famtripy)',
      paid: true,
    },
    {
      daysAgo: 9,
      seller: P_AUTOKAR,
      title: 'Autokar Gdańsk – Kraków – Gdańsk, wycieczka SP 7 (zaliczka)',
      net: 6400,
      vat: '8',
      category: 'Bilety lotnicze, autokarowe i promowe',
      paid: false,
      dueDays: 14,
    },
    {
      daysAgo: 3,
      seller: P_NAJEM,
      title: 'Najem lokalu biura w galerii – miesiąc',
      net: 4200,
      vat: '23',
      category: 'Najem i leasing',
      paid: false,
      review: 'new',
      dueDays: 10,
    },
    {
      daysAgo: 1,
      seller: P_SYSTEM,
      title: 'System rezerwacyjny – abonament i opłaty za rezerwacje',
      net: 1020,
      vat: '23',
      category: 'Systemy rezerwacyjne i prowizje',
      paid: false,
      review: 'new',
      dueDays: 14,
    },
  ],
  offers: [
    {
      daysAgo: 6,
      title: 'Wyjazd firmowy – Malta, 4 dni, 18 osób',
      status: 'sent',
      buyer: P_FIRMA,
      lines: [
        { name: 'Organizacja wyjazdu firmowego – usługa agenta', unit: 'os.', qty: 18, price: 85, vat: '23' },
        { name: 'Opłata rezerwacyjna (bilet lotniczy)', unit: 'szt.', qty: 18, price: 60, vat: '23' },
      ],
      notes:
        'Cena imprezy u organizatora: 3 450 zł/os. (przelot, hotel 4*, śniadania i kolacje, transfery). Zaliczka 30% przy podpisaniu umowy.',
    },
    {
      daysAgo: 25,
      title: 'Wycieczka szkolna Kraków i Wieliczka, 3 dni',
      status: 'accepted',
      buyer: P_SZKOLA,
      lines: [{ name: 'Przygotowanie wycieczki szkolnej – usługa agenta', unit: 'os.', qty: 48, price: 35, vat: '23' }],
      notes: 'Autokar, 2 noclegi w hostelu, przewodnik, bilety do kopalni soli. Ubezpieczenie NNW w cenie.',
    },
    {
      daysAgo: 2,
      title: 'Wyjazd integracyjny – Mazury, weekend',
      status: 'draft',
      buyer: {
        name: 'Pracownia Architektoniczna Kreska',
        nip: fakeNip(26),
        ...city('ul. Projektantów 6', '00-964', 'Łódź'),
      },
      lines: [{ name: 'Organizacja wyjazdu firmowego – usługa agenta', unit: 'os.', qty: 25, price: 85, vat: '23' }],
    },
  ],
  protocols: [],
  workers: [
    {
      first: 'Joanna',
      last: 'Malinowska',
      position: 'Konsultantka ds. turystyki',
      kind: 'employment_contract',
      gross: 5600,
      startDaysAgo: 720,
    },
    {
      first: 'Bartosz',
      last: 'Lewandowski',
      position: 'Specjalista ds. wyjazdów firmowych',
      kind: 'employment_contract',
      gross: 6200,
      startDaysAgo: 410,
    },
    {
      first: 'Natalia',
      last: 'Kowal',
      position: 'Pilotka wycieczek',
      kind: 'civil_law',
      hourly: 45,
      startDaysAgo: 90,
      endInDays: 120,
    },
  ],
  vehicles: [
    {
      registration: 'GD 7DEMO',
      make: 'Skoda',
      model: 'Superb Combi',
      year: 2023,
      vin: 'TMBDEM00000000011',
      fuel: 'petrol',
      odometer: 41200,
      inspectionInDays: 75,
      driver: 'Bartosz Lewandowski',
    },
  ],
  policies: [
    {
      number: 'KOM/2026/790011',
      type: 'oc_auto',
      insurer: 'Ochrona Demo TUiR S.A.',
      object: 'Skoda Superb GD 7DEMO (wyjazdy do klientów i hoteli)',
      vehicle: 0,
      startDaysAgo: 120,
      premium: 2350,
      frequency: 'annual',
    },
    {
      number: 'GT/2026/554410',
      type: 'other',
      insurer: 'TU Gwarancje Turystyczne Demo S.A.',
      object: 'Gwarancja ubezpieczeniowa agenta turystycznego (wpis do rejestru)',
      startDaysAgo: 340,
      endInDays: 25,
      premium: 2400,
      frequency: 'annual',
      agent: 'Agencja Ubezpieczeń Demo, Anna Polisowa',
      notes: 'Przedłużyć przed końcem okresu, inaczej marszałek województwa wykreśli biuro z rejestru.',
    },
    {
      number: 'OC/2026/779120',
      type: 'oc_firm',
      insurer: 'TU Bezpieczna Demo S.A.',
      object: 'OC działalności agenta turystycznego',
      startDaysAgo: 150,
      premium: 1100,
      frequency: 'annual',
    },
    {
      number: 'MAJ/2026/112045',
      type: 'property',
      insurer: 'Ochrona Demo TUiR S.A.',
      object: 'Wyposażenie biura w galerii (komputery, meble)',
      startDaysAgo: 200,
      premium: 640,
      frequency: 'annual',
    },
  ],
  bankExtras: [
    // Wpłaty klientów za imprezy i przekazanie ich organizatorom (agent tylko pośredniczy)
    {
      daysAgo: 38,
      amount: 13800,
      name: 'Anna i Piotr Przykładowi',
      title: 'Wpłata za imprezę LW/2026/4410 – Wyspy Kanaryjskie',
    },
    { daysAgo: 37, amount: -13800, name: P_TOUR1.name, title: 'Przekazanie wpłaty klienta – rezerwacja LW/2026/4410' },
    {
      daysAgo: 14,
      amount: 6240,
      name: 'Szkoła Podstawowa nr 7 Demo w Gdańsku',
      title: 'Zaliczka za wycieczkę Kraków – Wieliczka',
    },
    { daysAgo: 8, amount: 9150, name: 'Ewa Testowa', title: 'Wpłata za ferie – rezerwacja GJ/2026/0318' },
    { daysAgo: 7, amount: -9150, name: P_TOUR2.name, title: 'Przekazanie wpłaty klienta – rezerwacja GJ/2026/0318' },
    { daysAgo: 50, amount: -2410, name: 'ZUS', title: 'Składki ZUS za poprzedni miesiąc' },
    { daysAgo: 20, amount: -2410, name: 'ZUS', title: 'Składki ZUS za poprzedni miesiąc' },
    { daysAgo: 49, amount: -10120, name: 'Wynagrodzenia', title: 'Wypłaty pracowników za poprzedni miesiąc' },
    { daysAgo: 19, amount: -10120, name: 'Wynagrodzenia', title: 'Wypłaty pracowników za poprzedni miesiąc' },
    { daysAgo: 30, amount: -29, name: 'Bank Demo S.A.', title: 'Opłata za prowadzenie rachunku' },
    { daysAgo: 0, amount: -29, name: 'Bank Demo S.A.', title: 'Opłata za prowadzenie rachunku' },
  ],
}

// FIRMA PRODUKCYJNA (zakład produkujący stalowe zbiorniki, część zagranicznej grupy)
const M_STAL: DemoParty = {
  name: 'Stal-Serwis Centrum Blach Demo sp. z o.o.',
  nip: fakeNip(121),
  ...city('ul. Hutnicza 14', '00-931', 'Łódź'),
  email: 'zamowienia@stal-serwis.example.com',
}
const M_OSPRZET: DemoParty = {
  name: 'Armatura Paliwowa Demo sp. z o.o.',
  nip: fakeNip(122),
  ...city('ul. Zaworowa 6', '00-932', 'Poznań'),
  email: 'handel@armatura-demo.example.com',
}
const M_GAZY: DemoParty = {
  name: 'Gazy Techniczne Demo S.A.',
  nip: fakeNip(123),
  ...city('ul. Butlowa 2', '00-933', 'Warszawa'),
}
const M_LAKIER: DemoParty = {
  name: 'Farby Proszkowe Demo sp. z o.o.',
  nip: fakeNip(124),
  ...city('ul. Lakiernicza 9', '00-934', 'Wrocław'),
}
const M_SPAW: DemoParty = {
  name: 'Technika Spawalnicza Demo sp. j.',
  nip: fakeNip(125),
  ...city('ul. Elektrodowa 3', '00-935', 'Łódź'),
}
const M_UDT: DemoParty = {
  name: 'Serwis Suwnic i Urządzeń Dźwigowych Demo',
  nip: fakeNip(126),
  ...city('ul. Dźwigowa 11', '00-936', 'Łódź'),
}
const M_LAB: DemoParty = {
  name: 'Laboratorium Badań Nieniszczących Demo sp. z o.o.',
  nip: fakeNip(127),
  ...city('ul. Pomiarowa 5', '00-937', 'Gliwice'),
  email: 'raporty@lab-ndt.example.com',
}
const M_SPED: DemoParty = {
  name: 'Spedycja Ciężka Demo sp. z o.o.',
  nip: fakeNip(128),
  ...city('ul. Naczepowa 20', '00-938', 'Stryków'),
  email: 'zlecenia@spedycja-ciezka.example.com',
}
const M_HALA: DemoParty = {
  name: 'Park Przemysłowy Demo sp. z o.o.',
  nip: fakeNip(129),
  ...city('ul. Fabryczna 1', '00-939', 'Kutno'),
}
const M_PRAD: DemoParty = {
  name: 'Energia Przemysłowa Demo S.A.',
  nip: fakeNip(130),
  ...city('ul. Transformatorowa 8', '00-941', 'Łódź'),
}
const M_BHP: DemoParty = {
  name: 'BHP Odzież Robocza Demo s.c.',
  nip: fakeNip(131),
  ...city('ul. Ochronna 4', '00-942', 'Łódź'),
}
const M_IT: DemoParty = {
  name: 'Systemy IT dla Przemysłu Demo sp. z o.o.',
  nip: fakeNip(132),
  ...city('ul. Serwerowa 15', '00-943', 'Warszawa'),
}
const M_OCHRONA: DemoParty = {
  name: 'Ochrona Obiektów Demo sp. z o.o.',
  nip: fakeNip(133),
  ...city('ul. Strażnicza 2', '00-944', 'Kutno'),
}
const M_LEASING: DemoParty = {
  name: 'Leasing Pojazdów Demo sp. z o.o.',
  nip: fakeNip(19),
  ...city('ul. Ratalna 12', '00-958', 'Warszawa'),
}

const M_AGRO: DemoParty = {
  name: 'Agro-Paliwa Hurt Demo sp. z o.o.',
  nip: fakeNip(141),
  ...city('ul. Rolnicza 30', '00-945', 'Płock'),
  email: 'zakupy@agro-paliwa.example.com',
}
const M_DROGI: DemoParty = {
  name: 'Budowy Drogowe Trakt Demo S.A.',
  nip: fakeNip(142),
  ...city('ul. Asfaltowa 7', '00-946', 'Warszawa'),
  email: 'zaopatrzenie@trakt-demo.example.com',
}
const M_STACJE: DemoParty = {
  name: 'Stacje Paliw Regionalne Demo sp. z o.o.',
  nip: fakeNip(143),
  ...city('ul. Dystrybutorów 12', '00-947', 'Bydgoszcz'),
  email: 'inwestycje@stacje-demo.example.com',
}
const M_KOPALNIA: DemoParty = {
  name: 'Kopalnia Kruszyw Demo sp. z o.o.',
  nip: fakeNip(144),
  ...city('ul. Żwirowa 1', '00-948', 'Kielce'),
  email: 'logistyka@kruszywa-demo.example.com',
}
const M_WYPOZ: DemoParty = {
  name: 'Wypożyczalnia Maszyn Budowlanych Demo sp. z o.o.',
  nip: fakeNip(145),
  ...city('ul. Koparkowa 3', '00-949', 'Katowice'),
  email: 'flota@wypozyczalnia-demo.example.com',
}

export const DEMO_DATA: Record<DemoCompanyKind, DemoDataset> = {
  budowlana,
  auto,
  kwiaciarnia,
  salon,
  transport,
  turystyka,
  ...UA_DEMO_DATA,
}

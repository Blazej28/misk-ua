/**
 * Przetargi publiczne: kategorie (wg działów CPV), województwa i etykiety – wspólne dla serwera i ekranu.
 */

export interface TenderCategory {
  key: string
  label: string
  /** Działy CPV (pierwsze 2 cyfry kodu). */
  divisions: string[]
}

export const TENDER_CATEGORIES: TenderCategory[] = [
  { key: 'budowlane', label: 'Roboty budowlane', divisions: ['45'] },
  { key: 'projekty', label: 'Projekty i nadzór budowlany', divisions: ['71'] },
  { key: 'materialy', label: 'Materiały i konstrukcje budowlane', divisions: ['44', '14'] },
  { key: 'naprawy', label: 'Naprawy i konserwacja', divisions: ['50'] },
  { key: 'instalacje', label: 'Instalacje, maszyny i urządzenia', divisions: ['31', '42', '43', '51', '38'] },
  { key: 'srodowisko', label: 'Odpady, sprzątanie i zieleń', divisions: ['90', '77'] },
  { key: 'transport', label: 'Pojazdy i transport', divisions: ['34', '60', '63'] },
  { key: 'it', label: 'IT, oprogramowanie i łączność', divisions: ['30', '32', '48', '64', '72'] },
  { key: 'energia', label: 'Energia i paliwa', divisions: ['09', '65'] },
  { key: 'medyczne', label: 'Medyczne i zdrowie', divisions: ['33', '85'] },
  { key: 'zywnosc', label: 'Żywność i catering', divisions: ['03', '15', '55'] },
  { key: 'wyposazenie', label: 'Meble, odzież i wyposażenie', divisions: ['18', '19', '22', '24', '35', '37', '39'] },
  { key: 'uslugi', label: 'Usługi biznesowe, szkolenia i inne', divisions: ['66', '70', '73', '75', '76', '79', '80', '92', '98'] },
  { key: 'inne', label: 'Inne', divisions: [] },
]

/** Kategorie, które razem tworzą skrót „Dla budowlanki” (plus każde zamówienie typu Roboty budowlane). */
export const CONSTRUCTION_CATEGORIES = ['budowlane', 'projekty', 'materialy']

export const CATEGORY_LABEL: Record<string, string> = Object.fromEntries(TENDER_CATEGORIES.map(c => [c.key, c.label]))

export function categoryForCpv(cpv: string | null | undefined): string {
  const div = (cpv ?? '').slice(0, 2)
  return TENDER_CATEGORIES.find(c => c.divisions.includes(div))?.key ?? 'inne'
}

/** Rodzaj robót budowlanych z kodu CPV 45… (podtytuł przy przetargu). */
const WORKS_KIND: [string, string][] = [
  ['4511', 'Przygotowanie terenu, rozbiórki, ziemne'],
  ['4521', 'Budynki'],
  ['4522', 'Obiekty inżynieryjne'],
  ['4523', 'Drogi, rurociągi, sieci'],
  ['4524', 'Budowle wodne'],
  ['4525', 'Obiekty przemysłowe i energetyczne'],
  ['4526', 'Dachy i roboty specjalistyczne'],
  ['4531', 'Instalacje elektryczne'],
  ['4532', 'Izolacje'],
  ['4533', 'Instalacje sanitarne i grzewcze'],
  ['4534', 'Ogrodzenia i zabezpieczenia'],
  ['4535', 'Instalacje mechaniczne'],
  ['4541', 'Tynkowanie'],
  ['4542', 'Stolarka i ślusarka'],
  ['4543', 'Posadzki i okładziny'],
  ['4544', 'Malowanie i szklenie'],
  ['4545', 'Wykończenia i remonty'],
  ['455', 'Wynajem sprzętu z operatorem'],
]

export function worksKind(cpv: string | null | undefined): string | null {
  if (!cpv?.startsWith('45')) return null
  return WORKS_KIND.find(([p]) => cpv.startsWith(p))?.[1] ?? null
}

export const PROVINCES = [
  'dolnośląskie',
  'kujawsko-pomorskie',
  'lubelskie',
  'lubuskie',
  'łódzkie',
  'małopolskie',
  'mazowieckie',
  'opolskie',
  'podkarpackie',
  'podlaskie',
  'pomorskie',
  'śląskie',
  'świętokrzyskie',
  'warmińsko-mazurskie',
  'wielkopolskie',
  'zachodniopomorskie',
]

/** BZP podaje województwo zamawiającego jako „PL” + kod TERYT (np. PL14 = mazowieckie). */
const TERYT: Record<string, string> = {
  '02': 'dolnośląskie',
  '04': 'kujawsko-pomorskie',
  '06': 'lubelskie',
  '08': 'lubuskie',
  '10': 'łódzkie',
  '12': 'małopolskie',
  '14': 'mazowieckie',
  '16': 'opolskie',
  '18': 'podkarpackie',
  '20': 'podlaskie',
  '22': 'pomorskie',
  '24': 'śląskie',
  '26': 'świętokrzyskie',
  '28': 'warmińsko-mazurskie',
  '30': 'wielkopolskie',
  '32': 'zachodniopomorskie',
}

/** TED podaje miejsce realizacji kodem NUTS (np. PL516); województwo = NUTS 2. */
const NUTS2: Record<string, string> = {
  PL21: 'małopolskie',
  PL22: 'śląskie',
  PL41: 'wielkopolskie',
  PL42: 'zachodniopomorskie',
  PL43: 'lubuskie',
  PL51: 'dolnośląskie',
  PL52: 'opolskie',
  PL61: 'kujawsko-pomorskie',
  PL62: 'warmińsko-mazurskie',
  PL63: 'pomorskie',
  PL71: 'łódzkie',
  PL72: 'świętokrzyskie',
  PL81: 'lubelskie',
  PL82: 'podkarpackie',
  PL84: 'podlaskie',
  PL91: 'mazowieckie',
  PL92: 'mazowieckie',
}

export function provinceFromTeryt(code: string | null | undefined): string | null {
  const m = /^PL(\d{2})$/.exec((code ?? '').trim())
  return m ? (TERYT[m[1]] ?? null) : null
}

export function provinceFromNuts(code: string | null | undefined): string | null {
  return NUTS2[(code ?? '').trim().slice(0, 4).toUpperCase()] ?? null
}

export function provinceFromText(text: string | null | undefined): string | null {
  const t = (text ?? '').toLowerCase().trim()
  return PROVINCES.find(p => t.startsWith(p)) ?? null
}

export const ORDER_TYPE_LABEL: Record<string, string> = {
  works: 'Roboty budowlane',
  supplies: 'Dostawy',
  services: 'Usługi',
}

export const SOURCE_LABEL: Record<string, string> = {
  bzp: 'e-Zamówienia (BZP)',
  ted: 'TED (Unia Europejska)',
}

export const MARK_LABEL: Record<string, string> = {
  watch: 'Obserwuję',
  bid: 'Składamy ofertę',
  hidden: 'Ukryty',
}

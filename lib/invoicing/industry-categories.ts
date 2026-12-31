/**
 * Zestawy kategorii kosztów dopasowane do branży firmy (wg PKD z CEIDG / KRS albo wpisanego przy rejestracji).
 * Nowa firma dostaje przy pierwszym użyciu kategorii zestaw swojej branży zamiast jednej listy dla wszystkich.
 * Firm, które już mają kategorie, to nie dotyczy.
 *
 * Wzory: ręcznie przygotowane kategorie sklepu spożywczego z cukiernią (SMAKOL) i firmy wykończeniowej (KUPCY).
 */

export type CategoryColor =
  'slate' | 'blue' | 'green' | 'amber' | 'orange' | 'red' | 'violet' | 'pink' | 'teal' | 'cyan'

export interface TemplateCategory {
  name: string
  color: CategoryColor
}

export interface IndustryTemplate {
  key: string
  /** Nazwa branży dla użytkownika i dla AI */
  label: string
  /** Kategorie branżowe (na górze listy) */
  categories: TemplateCategory[]
  /** Kategorie wspólne, których ta branża nie potrzebuje (bo ma dokładniejsze własne) */
  skipCommon?: string[]
  /** Kategorie wspólne dla firm z lokalem, maszynami, chłodniami (prąd i gaz osobno) */
  energy?: boolean
}

/** Kategorie, które ma każda firma (pod kategoriami branżowymi). */
export const COMMON_CATEGORIES: TemplateCategory[] = [
  { name: 'Paliwo i transport', color: 'orange' },
  { name: 'Media i telekomunikacja', color: 'cyan' },
  { name: 'Najem i leasing', color: 'teal' },
  { name: 'Biuro i oprogramowanie', color: 'pink' },
  { name: 'Reklama i marketing', color: 'pink' },
  { name: 'Ubezpieczenia', color: 'slate' },
  { name: 'Księgowość i usługi prawne', color: 'green' },
  { name: 'Opłaty bankowe', color: 'cyan' },
  { name: 'ZUS', color: 'red' },
  { name: 'PIT-4', color: 'orange' },
  { name: 'Wynagrodzenia', color: 'violet' },
  { name: 'Inne koszty', color: 'slate' },
]

const ENERGY: TemplateCategory = { name: 'Energia elektryczna i gaz', color: 'orange' }

export const INDUSTRY_TEMPLATES: IndustryTemplate[] = [
  {
    key: 'budowlanka',
    label: 'budownictwo, remonty i wykończenia',
    categories: [
      { name: 'Materiały budowlane', color: 'blue' },
      { name: 'Usługi podwykonawców', color: 'violet' },
      { name: 'Elektronarzędzia i narzędzia', color: 'blue' },
      { name: 'Wynajem sprzętu i rusztowań', color: 'teal' },
      { name: 'Auta firmowe i serwis', color: 'orange' },
      { name: 'BHP i odzież robocza', color: 'red' },
      { name: 'Wywóz śmieci i gruzu', color: 'slate' },
    ],
  },
  {
    key: 'sklep_spozywczy',
    label: 'sklep spożywczy',
    energy: true,
    categories: [
      { name: 'Towar spożywczy do odsprzedaży', color: 'blue' },
      { name: 'Pieczywo i wyroby cukiernicze', color: 'amber' },
      { name: 'Mięso i wędliny', color: 'red' },
      { name: 'Nabiał', color: 'cyan' },
      { name: 'Warzywa i owoce', color: 'green' },
      { name: 'Napoje i alkohol', color: 'violet' },
      { name: 'Chemia i towar przemysłowy', color: 'pink' },
      { name: 'Opakowania i artykuły jednorazowe', color: 'slate' },
      { name: 'Terminale płatnicze i kasy fiskalne', color: 'teal' },
      { name: 'Sprzęt, chłodnictwo i serwis', color: 'violet' },
      { name: 'Sanepid, DDD i BHP', color: 'red' },
      { name: 'Wywóz odpadów', color: 'slate' },
    ],
  },
  {
    key: 'produkcja_spozywcza',
    label: 'piekarnia, cukiernia lub produkcja żywności',
    energy: true,
    categories: [
      { name: 'Surowce (mąka, cukier, tłuszcze, nabiał)', color: 'amber' },
      { name: 'Dodatki i półprodukty', color: 'orange' },
      { name: 'Opakowania i etykiety', color: 'slate' },
      { name: 'Maszyny, części i serwis', color: 'violet' },
      { name: 'Sanepid, DDD i BHP', color: 'red' },
      { name: 'Wywóz odpadów', color: 'slate' },
    ],
  },
  {
    key: 'gastronomia',
    label: 'gastronomia (restauracja, kawiarnia, catering)',
    energy: true,
    categories: [
      { name: 'Produkty spożywcze', color: 'green' },
      { name: 'Napoje i alkohol', color: 'violet' },
      { name: 'Opakowania na wynos', color: 'slate' },
      { name: 'Sprzęt kuchenny i serwis', color: 'violet' },
      { name: 'Środki czystości', color: 'cyan' },
      { name: 'Prowizje platform dostaw', color: 'pink' },
      { name: 'Terminale płatnicze i kasy fiskalne', color: 'teal' },
      { name: 'Sanepid, DDD i BHP', color: 'red' },
      { name: 'Wywóz odpadów', color: 'slate' },
    ],
  },
  {
    key: 'hotelarstwo',
    label: 'hotel, pensjonat lub wynajem krótkoterminowy',
    energy: true,
    categories: [
      { name: 'Wyposażenie pokoi i pościel', color: 'blue' },
      { name: 'Żywność i napoje dla gości', color: 'green' },
      { name: 'Środki czystości i kosmetyki dla gości', color: 'cyan' },
      { name: 'Pranie i sprzątanie', color: 'teal' },
      { name: 'Prowizje portali rezerwacyjnych', color: 'pink' },
      { name: 'Remonty i naprawy', color: 'amber' },
    ],
  },
  {
    key: 'serwis_aut',
    label: 'warsztat samochodowy lub myjnia',
    energy: true,
    categories: [
      { name: 'Części i materiały warsztatowe', color: 'blue' },
      { name: 'Oleje, płyny i chemia', color: 'amber' },
      { name: 'Narzędzia i wyposażenie warsztatu', color: 'violet' },
      { name: 'Usługi obce', color: 'teal' },
      { name: 'Utylizacja odpadów', color: 'slate' },
      { name: 'BHP i odzież robocza', color: 'red' },
    ],
  },
  {
    key: 'handel',
    label: 'handel (sklep, hurtownia, sprzedaż internetowa)',
    categories: [
      { name: 'Towar do odsprzedaży', color: 'blue' },
      { name: 'Kurierzy i wysyłka', color: 'orange' },
      { name: 'Opakowania', color: 'slate' },
      { name: 'Prowizje platform sprzedażowych', color: 'pink' },
      { name: 'Terminale płatnicze i kasy fiskalne', color: 'teal' },
      { name: 'Wyposażenie sklepu i magazynu', color: 'violet' },
    ],
  },
  {
    key: 'transport',
    label: 'transport i logistyka',
    skipCommon: ['Paliwo i transport'],
    categories: [
      { name: 'Paliwo', color: 'orange' },
      { name: 'Opłaty drogowe i winiety', color: 'amber' },
      { name: 'Serwis i naprawy pojazdów', color: 'violet' },
      { name: 'Opony', color: 'slate' },
      { name: 'Podwykonawcy transportowi', color: 'blue' },
      { name: 'Delegacje i noclegi kierowców', color: 'teal' },
      { name: 'GPS, tachografy i łączność', color: 'cyan' },
    ],
  },
  {
    key: 'it',
    label: 'IT i oprogramowanie',
    skipCommon: ['Biuro i oprogramowanie'],
    categories: [
      { name: 'Sprzęt komputerowy', color: 'blue' },
      { name: 'Oprogramowanie i licencje', color: 'violet' },
      { name: 'Chmura i hosting', color: 'cyan' },
      { name: 'Podwykonawcy IT', color: 'teal' },
      { name: 'Szkolenia i konferencje', color: 'green' },
      { name: 'Biuro i coworking', color: 'pink' },
    ],
  },
  {
    key: 'turystyka',
    label: 'biuro podróży, agent lub organizator turystyki',
    categories: [
      { name: 'Usługi organizatorów turystyki', color: 'blue' },
      { name: 'Noclegi i wyżywienie dla klientów', color: 'teal' },
      { name: 'Bilety lotnicze, autokarowe i promowe', color: 'orange' },
      { name: 'Ubezpieczenia podróżne klientów', color: 'slate' },
      { name: 'Gwarancja turystyczna i TFG', color: 'red' },
      { name: 'Systemy rezerwacyjne i prowizje', color: 'violet' },
      { name: 'Katalogi i materiały reklamowe', color: 'pink' },
      { name: 'Wyjazdy studyjne (famtripy)', color: 'green' },
    ],
  },
  {
    key: 'uslugi_profesjonalne',
    label: 'usługi dla firm (doradztwo, biuro rachunkowe, projektowanie, szkolenia)',
    categories: [
      { name: 'Usługi obce i podwykonawcy', color: 'violet' },
      { name: 'Sprzęt komputerowy', color: 'blue' },
      { name: 'Szkolenia i literatura fachowa', color: 'green' },
      { name: 'Podróże służbowe', color: 'teal' },
    ],
  },
  {
    key: 'uroda_zdrowie',
    label: 'uroda i zdrowie (salon, gabinet)',
    energy: true,
    categories: [
      { name: 'Kosmetyki i preparaty', color: 'pink' },
      { name: 'Materiały jednorazowe', color: 'slate' },
      { name: 'Sprzęt i wyposażenie gabinetu', color: 'violet' },
      { name: 'Środki czystości i dezynfekcja', color: 'cyan' },
      { name: 'Szkolenia', color: 'green' },
      { name: 'Terminale płatnicze i kasy fiskalne', color: 'teal' },
    ],
  },
  {
    key: 'nieruchomosci',
    label: 'wynajem i zarządzanie nieruchomościami',
    categories: [
      { name: 'Remonty i naprawy', color: 'amber' },
      { name: 'Czynsze i opłaty wspólnoty', color: 'teal' },
      { name: 'Media w lokalach', color: 'cyan' },
      { name: 'Wyposażenie lokali', color: 'blue' },
      { name: 'Podatek od nieruchomości', color: 'red' },
      { name: 'Zarządca i pośrednicy', color: 'violet' },
    ],
  },
  {
    key: 'produkcja',
    label: 'produkcja',
    energy: true,
    categories: [
      { name: 'Surowce i materiały produkcyjne', color: 'blue' },
      { name: 'Narzędzia i części', color: 'violet' },
      { name: 'Maszyny i serwis', color: 'violet' },
      { name: 'Opakowania', color: 'slate' },
      { name: 'Usługi obce', color: 'teal' },
      { name: 'BHP i odzież robocza', color: 'red' },
      { name: 'Wywóz odpadów', color: 'slate' },
    ],
  },
  {
    key: 'rolnictwo',
    label: 'rolnictwo i ogrodnictwo',
    skipCommon: ['Paliwo i transport'],
    categories: [
      { name: 'Nasiona i sadzonki', color: 'green' },
      { name: 'Nawozy i środki ochrony roślin', color: 'amber' },
      { name: 'Pasze', color: 'orange' },
      { name: 'Paliwo', color: 'orange' },
      { name: 'Maszyny, części i serwis', color: 'violet' },
      { name: 'Usługi rolnicze i weterynaryjne', color: 'teal' },
    ],
  },
  {
    key: 'ogolna',
    label: 'działalność ogólna',
    categories: [
      { name: 'Towary i materiały', color: 'blue' },
      { name: 'Usługi obce', color: 'violet' },
    ],
  },
]

const byKey = new Map(INDUSTRY_TEMPLATES.map(t => [t.key, t]))

export function getTemplate(key: string | null | undefined): IndustryTemplate {
  return (key && byKey.get(key)) || byKey.get('ogolna')!
}

/** Branża z jednego kodu PKD („47.11.Z”, „4711Z”). */
export function industryForPkd(pkd: string | null | undefined): string | null {
  const digits = String(pkd ?? '').replace(/[^0-9]/g, '')
  if (digits.length < 2) return null
  const d = Number(digits.slice(0, 2))
  const g = digits.length >= 3 ? digits.slice(0, 3) : '' // grupa, np. 471
  const c = digits.length >= 4 ? digits.slice(0, 4) : '' // klasa, np. 4711

  if (d >= 1 && d <= 3) return 'rolnictwo'
  if (d === 10 || d === 11) return 'produkcja_spozywcza'
  if (d >= 12 && d <= 33) return 'produkcja'
  if (d >= 41 && d <= 43) return 'budowlanka'
  // PKD 2025: naprawa pojazdów to 95.3 (dawniej 45.2), a uroda 96.21–96.23 (dawniej 96.02 i 96.04)
  if (g === '452' || g === '953') return 'serwis_aut'
  if (d === 45) return 'handel'
  if (d === 46) return g === '463' ? 'sklep_spozywczy' : 'handel'
  if (d === 47) {
    // 47.81 to w PKD 2025 sprzedaż samochodów (w PKD 2007 stragany z żywnością)
    if (c === '4711' || g === '472') return 'sklep_spozywczy'
    return 'handel'
  }
  if (d >= 49 && d <= 53) return 'transport'
  if (d === 55) return 'hotelarstwo'
  if (d === 56) return 'gastronomia'
  if (c === '5821' || c === '5829' || d === 62 || d === 63) return 'it'
  if (d === 68) return 'nieruchomosci'
  if (d === 79) return 'turystyka'
  if ((d >= 69 && d <= 75) || d === 78 || d === 82 || d === 85) return 'uslugi_profesjonalne'
  if (d === 86 || d === 87 || c === '9602' || c === '9604' || g === '962') return 'uroda_zdrowie'
  if (c === '8121' || c === '8122' || c === '8130') return 'budowlanka'
  return null
}

/** Branża firmy: najpierw główne PKD, potem przeważające z rejestru, potem pozostałe kody. */
export function industryForCompany(c: { pkd_main?: string | null; pkd_codes?: unknown }): string {
  const fromMain = industryForPkd(c.pkd_main)
  if (fromMain) return fromMain
  const codes = Array.isArray(c.pkd_codes) ? (c.pkd_codes as { code?: string; main?: boolean }[]) : []
  const ordered = [...codes.filter(x => x?.main), ...codes.filter(x => !x?.main)]
  for (const x of ordered) {
    const k = industryForPkd(x?.code)
    if (k) return k
  }
  return 'ogolna'
}

/** Pełna lista kategorii dla branży: branżowe, prąd i gaz (gdy potrzebne), wspólne. Bez duplikatów. */
export function categoriesForIndustry(key: string | null | undefined): TemplateCategory[] {
  const t = getTemplate(key)
  const skip = new Set((t.skipCommon ?? []).map(n => n.toLowerCase()))
  const out: TemplateCategory[] = []
  const seen = new Set<string>()
  for (const c of [...t.categories, ...(t.energy ? [ENERGY] : []), ...COMMON_CATEGORIES]) {
    const k = c.name.trim().toLowerCase()
    if (seen.has(k) || skip.has(k)) continue
    seen.add(k)
    out.push(c)
  }
  return out
}

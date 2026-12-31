/**
 * Ceny materiałów z faktur zakupowych (KSeF): pozycje faktur z materiałami budowlanymi trafiają
 * do zakładki „Zużycie materiałów” jako propozycje (na czerwono), z odnośnikiem do faktury.
 *
 * - pozycje filtrujemy listą słów (płyty, profile, kleje, fugi, grunty, gładzie, taśmy, wkręty…),
 *   narzędzia, odzież, chemię gospodarczą, transport i usługi pomijamy,
 * - ten sam produkt (ta sama znormalizowana nazwa) to jeden materiał; cena = ostatni zakup,
 * - znane odpowiedniki materiałów z Kalkulatora i kart Rigips (np. Kreisel Expert 3, Grunt BAT, CW 75)
 *   dostają cenę i opakowanie z faktury zamiast tworzyć duplikat,
 * - opakowanie (kg, l, m², mb, szt.) odczytujemy z nazwy pozycji, np. „GKBI 12.5 120 x 200” = 2,4 m².
 */

import type { FaLine } from '@/lib/ksef/fa-xml'
import { normalizePhrase } from './offer-match'

/** Słowa, po których rozpoznajemy materiał budowlany (na znormalizowanej nazwie). */
const MATERIAL_WORDS = [
  /\bplyt/,
  /\bgk[bfi]*\b/,
  /\bprofil/,
  /\b(cw|uw|cd|ud|ua|d)\s?\d{2,3}\b/,
  /\bklej\b/,
  /\bzaprawa/,
  /\bfug/,
  /\bgrunt/,
  /\bgips/,
  /\bgladz/,
  /\bsilikon/,
  /\bmapesil/,
  /\bultracolor/,
  /\bakryl/,
  /\btasm\w* (uszcz|spoin|tt)/,
  /\btuff ?tape/,
  /\bwkret/,
  /\bkolek|\bkolki/,
  /\bnaroz/,
  /\bwelna|\baku ?plyta/,
  /\btynk\b(?! tasma)/,
  /\bemulsja/,
  /\bfarba/,
  /\bwieszak/,
  /\bsufit/,
  /\bosb\b/,
  /\bpiana/,
  /\bbetonkontakt/,
  /\bmegaron|\bsmig\b/,
  /\bsystem poziom/,
  /\bdrut z oczkiem/,
  /\bhydroizol|\bfolia w plynie/,
  /\bsiatka/,
  /\bmasa (szpach|samopoz)/,
  /\bwylewk/,
]
/** Wykluczenia (narzędzia, odzież, chemia gospodarcza, usługi), nawet gdy pasuje słowo powyżej. */
const NOT_MATERIAL = [
  /\brekawic/,
  /\bobuwie|\bbuty/,
  /\bokulary/,
  /\bwiert/,
  /\botwornic/,
  /\btarcz/,
  /\bkrazk/,
  /\bpapier (wodny|scier)/,
  /\bkielni/,
  /\bpaca\b/,
  /\bpila\b/,
  /\bszpachelk/,
  /\bwalek/,
  /\busluga|\btransport|\bpaleta|\bprzesylka/,
  /^(montaz|wykonanie|wykonie|ukladanie|klejenie|wyklejenie|prace|szpachlowanie|malowani|tynkowanie|murowanie|remont|kompleksow)/,
  /\bfolia malarska|\bfolia ochronna|\btasma malarska/,
  /\bkask|\bmaska|\bbezrekawnik/,
  /\bpolka\b|\bsegregator|\bkoszulki/,
  /\bdo (szyb|naczyn)/,
  /\bspray/,
  /\bzmywacz|\bsrodek do usuwania/,
  /\bkatownik bud/,
  /\brzep\b/,
  /\bmaszynka|\bprzecinark|\bzaciskark/,
]

/** Jednostki usług i najmu: takie pozycje nie są materiałem. */
const SERVICE_UNITS = /^(usl|usluga|rh|msc|mies|h|godz|kpl usl)$/

export function isMaterialLine(name: string, unit?: string | null): boolean {
  if (SERVICE_UNITS.test(normalizePhrase(unit ?? ''))) return false
  const n = normalizePhrase(name)
  return MATERIAL_WORDS.some(r => r.test(n)) && !NOT_MATERIAL.some(r => r.test(n))
}

const toNum = (v: string | number | null | undefined): number | null => {
  if (v === null || v === undefined || v === '') return null
  const x = Number(String(v).replace(/\s/g, '').replace(',', '.'))
  return Number.isFinite(x) ? x : null
}
const rate = (r?: string) => {
  const x = toNum(r)
  return x !== null && x > 0 && x < 100 ? x / 100 : 0.2
}

/** Cena netto za jednostkę z faktury (za szt./opak./mb… tak jak na fakturze). */
export function lineUnitNet(l: FaLine): number | null {
  const qty = toNum(l.qty)
  const unitNet = toNum(l.unitNet)
  if (unitNet !== null && unitNet > 0) return unitNet
  const net = toNum(l.net)
  if (net !== null && qty) return net / qty
  const unitGross = toNum(l.unitGross)
  if (unitGross !== null && unitGross > 0) return unitGross / (1 + rate(l.rate))
  const gross = toNum(l.gross)
  if (gross !== null && qty) return gross / qty / (1 + rate(l.rate))
  return null
}

export interface PackageInfo {
  qty: number
  unit: string
}

/**
 * Opakowanie z nazwy pozycji: „Klej … 25 kg” = 25 kg, „Grunt Bat 20l” = 20 l, „310ml” = 0,31 l,
 * „GKBI 12.5 120 x 200” = 2,4 m², „Wełna … 8.64 m2” = 8,64 m², „CW 75 4 m profil” = 4 mb,
 * „1000 szt” = 1000 szt. Pozycje sprzedawane w mb / m² / kg na fakturze zostają w tej jednostce.
 */
export function parsePackage(name: string, invoiceUnit?: string | null): PackageInfo {
  const u = normalizePhrase(invoiceUnit ?? '')
  if (/^(mb|m)$/.test(u)) return { qty: 1, unit: 'mb' }
  if (/^m2$/.test(u)) return { qty: 1, unit: 'm²' }
  if (/^kg$/.test(u)) return { qty: 1, unit: 'kg' }
  if (/^l$/.test(u)) return { qty: 1, unit: 'l' }
  const s = name.toLowerCase().replace(/,/g, '.')
  const n = (x: string) => Number(x)
  let m = s.match(/(\d{2,3})\s?x\s?(\d{3})(?!\s?mm)/)
  if (m && /p[lł]yt|gk|osb/.test(s)) {
    const area = (n(m[1]) * n(m[2])) / 10000
    if (area > 0.5 && area < 6) return { qty: Math.round(area * 1000) / 1000, unit: 'm²' }
  }
  if ((m = s.match(/(\d+(?:\.\d+)?)\s?m2\b/))) return { qty: n(m[1]), unit: 'm²' }
  if ((m = s.match(/(\d+(?:\.\d+)?)\s?kg\b/))) return { qty: n(m[1]), unit: 'kg' }
  if ((m = s.match(/(\d+(?:\.\d+)?)\s?ml\b/))) return { qty: n(m[1]) / 1000, unit: 'l' }
  if ((m = s.match(/(\d+(?:\.\d+)?)\s?l\b/))) return { qty: n(m[1]), unit: 'l' }
  // silikon / akryl w kartuszu bez pojemności w nazwie: standardowy kartusz 310 ml
  if (/silikon|mapesil|akryl/.test(s) && !/\d\s?(szt|kg)/.test(s)) return { qty: 0.31, unit: 'l' }
  // „(100SZT/OPAK)” przy pozycji liczonej w sztukach to opis kartonu, nie opakowanie
  if ((m = s.match(/(\d+)\s?szt(?!\s?\/\s?opak)/))) return { qty: n(m[1]), unit: 'szt.' }
  if ((m = s.match(/(?:l-)?(\d+(?:\.\d+)?)\s?(?:mb|m)\b/))) return { qty: n(m[1]), unit: 'mb' }
  return { qty: 1, unit: 'szt.' }
}

/** Nazwa materiału z nazwy pozycji: bez kodów w nawiasach, pisana normalnie zamiast WIELKIMI LITERAMI. */
export function materialName(lineName: string): string {
  let s = lineName
    .replace(/\s+/g, ' ')
    .replace(/\s*\/\d{3,}[\w-]*\/\s*/g, ' ')
    .replace(/\(\d{5,}\)/g, '')
    .trim()
  const letters = s.replace(/[^A-Za-zĄĆĘŁŃÓŚŹŻąćęłńóśźż]/g, '')
  if (letters && letters === letters.toUpperCase()) s = s.charAt(0) + s.slice(1).toLowerCase()
  return s.slice(0, 200)
}

/** Klucz produktu: ta sama znormalizowana nazwa = ten sam materiał. */
export const purchaseKey = (lineName: string) => normalizePhrase(lineName).slice(0, 300)

export interface LinkRule {
  test: RegExp
  /** Nazwa istniejącego materiału (z Kalkulatora / kart Rigips) */
  material: string
  /** Nowa nazwa po podpięciu (gdy stara opisywała inne opakowanie) */
  rename?: string
}

/** Znane odpowiedniki: pozycja z faktury → materiał już istniejący w tabeli. */
export const LINK_RULES: LinkRule[] = [
  { test: /\bexpert 3\b/, material: 'Klej C2TE S1' },
  { test: /\bexpert 2\b/, material: 'Klej C2TE' },
  { test: /\b(zp|weber) 412\b/, material: 'Klej C1T (płytki do 30x30)' },
  { test: /\bgrunt bat\b|\bgrunt\b.*\bpod plytk/, material: 'Grunt pod płytki' },
  {
    test: /\bbetonkontakt|\bgrunt\b.*\b(sczepn|szczepn|kontakt)/,
    material: 'Grunt kontaktowy (podłoża gładkie, stare płytki)',
  },
  { test: /\bgrunt\b.*\bglebok/, material: 'Grunt głęboko penetrujący (10 l)' },
  {
    test: /\bct ?16\b|\bgrunt\b.*\b(elewac|pod tynk|tynkow)/,
    material: 'Grunt do elewacji pod tynk cienkowarstwowy (10 l)',
  },
  { test: /\bgrunt\b.*\bfarb|\bpodklad\b.*\bfarb/, material: 'Grunt pod farby (5 l)' },
  { test: /\bultracolor plus\b|\bfuga\b.*\bcement/, material: 'Fuga cementowa CG2WA' },
  { test: /\bmapesil\b|\bsilikon sanit/, material: 'Silikon sanitarny (kartusz 310 ml)' },
  {
    test: /\bgkb plyta zwykla 12 5\b/,
    material: 'Płyta g-k Rigips PRO 12,5 mm (1,2 × 2,6 m)',
    rename: 'Płyta g-k GKB 12,5 mm',
  },
  { test: /^cw 75\b/, material: 'Profil CW 75 (3 m)', rename: 'Profil CW 75' },
  { test: /^uw 75\b/, material: 'Profil UW 75 (3 m)', rename: 'Profil UW 75' },
  {
    test: /\btasma spoinowa papier\b/,
    material: 'Taśma spoinowa papierowa (150 m)',
    rename: 'Taśma spoinowa papierowa',
  },
  { test: /\bwkret 3 5x ?25\b/, material: 'Wkręty TN 25 (1000 szt.)', rename: 'Wkręty TN 25' },
]

export function linkRuleFor(lineName: string): LinkRule | null {
  const n = normalizePhrase(lineName)
  return LINK_RULES.find(r => r.test.test(n)) ?? null
}

/** Kategoria materiału po nazwie (do grupowania w zakładce). */
export function materialCategory(lineName: string): string {
  const n = normalizePhrase(lineName)
  if (/\bklej\b|\bzaprawa/.test(n)) return 'Kleje'
  if (/\bfug|\bultracolor/.test(n)) return 'Fugi'
  if (/\bwkret|\bkolek|\bkolki/.test(n)) return 'Akcesoria'
  if (/\bsufit|\bdrut z oczkiem|\bt24\b/.test(n)) return 'Sufity podwieszane'
  if (/\bplyt|\bgk|\bprofil|\b(cw|uw|cd|ud|ua|d) ?\d{2,3}\b|\bwieszak|\bwelna|\baku|\bosb/.test(n)) return 'Ściany g-k'
  if (/\bgrunt|\bbetonkontakt/.test(n)) return 'Grunty'
  if (/\bsilikon|\bmapesil|\bakryl|\bpiana/.test(n)) return 'Silikony'
  if (/\bgips|\bgladz|\bmasa|\bmegaron|\bsmig|\btynk/.test(n)) return 'Gładzie i tynki'
  if (/\bemulsja|\bfarba/.test(n)) return 'Wylewki i farby'
  return 'Akcesoria'
}

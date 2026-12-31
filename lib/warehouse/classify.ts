/**
 * Magazyn z faktur zakupu: które pozycje faktury są towarem (na stan), a które usługą, paliwem, mediami itp.,
 * oraz kategoria pozycji magazynowej.
 */
import { normalizePhrase } from '@/lib/invoicing/offer-match'
import { isMaterialLine, materialCategory } from '@/lib/invoicing/purchase-materials'

const SERVICE_UNITS = /^(usl|usluga|uslugi|rh|msc|mies|miesiac|h|godz|km|kwh|m3|doba|dzien)$/
const NOT_GOODS = [
  /^(montaz|wykonanie|wykonie|ukladanie|klejenie|wyklejenie|prace|szpachlowanie|malowani|tynkowanie|murowanie|remont|kompleksow|naprawa|serwis)/,
  /\busluga|\btransport|\bprzesylka|\bdostaw[ac]\b|\bdostarcz\w* medi|\bwynajem|\bnajem|\bdzierzaw|\babonament|\bsubskrypc/,
  /\bdiagnostyka|\bwymiana|\butylizacja|\bobsluga|\bkontrola ukladu|\bmycie\b|\bprzelozenie/,
  /\bdiesel|\bpaliw|\bbenzyn|\bolej napedowy|\befecta\b|\bfuelsave|\blpg\b|\bon\b eko/,
  /\bopon|\bwspomagania|\bplyn do sprysk|\bodmrazacz|\bdodatek do oleju|\bolej atf|\bkierownic/,
  /\bkaucja|\boplata|\bprowizj|\bodsetk|\bzaliczk|\brabat\b|\bopakowanie zwrotne/,
]

export function isWarehouseLine(name: string, unit?: string | null): boolean {
  if (!name.trim()) return false
  if (SERVICE_UNITS.test(normalizePhrase(unit ?? ''))) return false
  const n = normalizePhrase(name)
  return !NOT_GOODS.some(r => r.test(n))
}

/** Jednostka z faktury w postaci do wyświetlania. */
export function warehouseUnit(unit?: string | null): string {
  const u = normalizePhrase(unit ?? '')
  if (/^(szt|sztuk|sztuki|sztuka|szt\w*)$/.test(u) || !u) return 'szt.'
  if (/^(opak|op|opk|opakowanie|pakiet)$/.test(u)) return 'opak.'
  if (/^(kpl|komplet|zestaw)$/.test(u)) return 'kpl'
  if (/^(par|para|pary)$/.test(u)) return 'para'
  if (/^(m2|mkw)$/.test(u)) return 'm²'
  if (/^(mb|m)$/.test(u)) return 'mb'
  if (/^(kg)$/.test(u)) return 'kg'
  if (/^(l|litr)$/.test(u)) return 'l'
  return (unit ?? 'szt.').slice(0, 12)
}

export const WAREHOUSE_CATEGORIES = [
  'Narzędzia i sprzęt',
  'BHP i odzież',
  'Instalacje',
  'Chemia i środki czystości',
  'Biuro i inne',
]

export function warehouseCategory(name: string): string {
  const n = normalizePhrase(name)
  if (/\brekawic|\bobuwie|\bbuty|\bokulary|\bkask|\bmaska|\bbezrekawnik|\bkurtk|\bspodni|\bodziez|\bnauszn/.test(n))
    return 'BHP i odzież'
  if (
    /\bwiert|\btarcz|\botwornic|\bpila\b|\bkielni|\bpaca\b|\bszpachel|\bwalek|\bklucz|\bmiara\b|\blata\b|\bdrabin|\bwyrzynark|\bmlot|\bbrzeszczot|\bdluta|\bakumulator|\btarnik|\bkatownik|\bmaszynk|\bprzecinark|\bzaciskark|\bostrz|\bnoz|\bpoziomic|\bmieszadl|\bwiadro|\bmiotl|\bszufelk|\bzamiatacz|\bpedzel|\bkrazk|\bpapier (wodny|scier)|\brzep\b|\blamp|\bprzedl|\brozgaleziacz|\bladowark|\bwkretark|\bszlifierk|\bkij\b|\bskrobak|\bsciagacz|\bnasadk|\bbit\b/.test(
      n,
    )
  )
    return 'Narzędzia i sprzęt'
  if (
    /\bkolano|\brura\b|\brury\b|\bzawor|\bsyfon|\blacznik pp|\bzlaczk|\bredukcj|\bumywalk|\bbateri\w* (umyw|wann|prysz)|\bkompakt|\bwago\b|\bszybkozl|\bmocowanie sanit|\bodplyw|\bkorek prob|\bpex\b|\bwent/.test(
      n,
    )
  )
    return 'Instalacje'
  if (isMaterialLine(name)) return materialCategory(name)
  if (
    /\bplyn|\bzmywacz|\bsrodek|\bgabk|\brecznik|\bworek|\bfolia|\btasma malarska|\bpasta|\bimpregnat|\bpianka/.test(n)
  )
    return 'Chemia i środki czystości'
  return 'Biuro i inne'
}

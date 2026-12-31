/**
 * JDG czy jednoosobowa spółka z o.o. – ile zostaje właścicielowi (orientacyjnie, rocznie, bez bazy i sieci).
 * Wspólne dla kreatora „Załóż firmę z MiSK” i okna „Najlepsza forma opodatkowania”.
 *
 * Jedyny wspólnik spółki z o.o. to w ZUS osoba prowadząca pozarolniczą działalność (art. 8 ust. 6 pkt 4 ustawy
 * o systemie ubezpieczeń społecznych): pełny ZUS bez ulg na start i składek preferencyjnych. Składka zdrowotna NIE jest
 * minimum z JDG, tylko 9% od 100% przeciętnego wynagrodzenia z IV kw. poprzedniego roku – w 2026 r. 830,58 zł miesięcznie
 * („osoby, które nie osiągają przychodów z działalności gospodarczej”, komunikat ZUS z 2.02.2026).
 * To ta sama kwota, co na ryczałcie przy przychodzie 60–300 tys. zł (też 100% wynagrodzenia).
 */
import { healthRyczaltAmounts, pitParams } from '@/lib/pit/params'
import { socialZus, zusParams } from '@/lib/settlement/zus'
import { compareTaxForms, type CompareInput, type CompareOption, type CompareResult } from '@/lib/tax-form-compare'

/** orientacyjny dodatkowy roczny koszt spółki z o.o. (pełna księgowość, sprawozdanie, KRS) */
export const ZOO_EXTRA_YEARLY_COSTS = 6_000
/** od tej różnicy rocznie wynik wskazuje jedną formę; mniejsza = wychodzi podobnie */
export const ZOO_CLEAR_DIFFERENCE = 10_000

export interface SoleShareholderZus {
  /** społeczne rocznie (0 przy etacie z pensją co najmniej minimalną) */
  social: number
  /** zdrowotna rocznie */
  health: number
  total: number
  /** true = GUS nie ogłosił jeszcze wynagrodzenia, zdrowotna policzona z ostatniego znanego roku */
  simulated: boolean
}

export function soleShareholderZus(year: number, o: { socialExempt?: boolean } = {}): SoleShareholderZus {
  const h = healthRyczaltAmounts(pitParams(year), { simulate: true })
  if (!h.amounts) throw new Error(`Brak przeciętnego wynagrodzenia do składki zdrowotnej na ${year} r.`)
  const social = o.socialExempt
    ? 0
    : Math.round(12 * socialZus({ variant: 'duzy', sickness: false }, zusParams(year)).social)
  const health = Math.round(12 * h.amounts.upTo300k)
  return { social, health, total: social + health, simulated: h.simulated }
}

/**
 * Najlepsza forma spółki do porównania z JDG: zwykły CIT 9% / 19%. Estoński CIT wymaga m.in. zatrudnienia
 * (art. 28j ustawy o CIT, docelowo 3 osoby poza wspólnikiem), więc sam nie może przesądzać wyniku.
 */
export function bestClassicCit(c: CompareResult): CompareOption | null {
  const o = c.options.filter(x => x.available && (x.key === 'cit_9' || x.key === 'cit_19'))
  return o.length ? o.reduce((a, b) => (b.net > a.net ? b : a)) : null
}

export interface SoleZooCompare {
  zus: SoleShareholderZus
  extraCosts: number
  jdg: { label: string; net: number }
  /** zwykły CIT, po wypłacie całego zysku, ZUS wspólnika i droższej księgowości */
  spolka: { label: string; net: number }
  /** estoński CIT – tylko dla porównania, gdy spółka spełni warunki */
  estonian: { net: number } | null
  /** spółka minus JDG */
  difference: number
  verdict: 'jdg' | 'spolka' | 'podobnie'
}

/** Porównanie dla działającej JDG na tych samych kwotach. null = firma nie jest JDG albo nie ma danych. */
export function compareWithSoleZoo(jdg: CompareResult, o: { socialExempt?: boolean } = {}): SoleZooCompare | null {
  const i: CompareInput = jdg.input
  if (i.legalForm !== 'jdg' || i.revenue <= 0) return null
  const best = jdg.options.find(x => x.key === jdg.best)
  const zoo = compareTaxForms({ ...i, legalForm: 'spolka_zoo', social: 0, laborFund: 0, ipBoxShare: 0 })
  const cit = bestClassicCit(zoo)
  if (!best || !cit) return null
  const zus = soleShareholderZus(i.year, o)
  const after = (net: number) => net - zus.total - ZOO_EXTRA_YEARLY_COSTS
  const est = zoo.options.find(x => x.key === 'estonski_cit' && x.available)
  const difference = after(cit.net) - best.net
  return {
    zus,
    extraCosts: ZOO_EXTRA_YEARLY_COSTS,
    jdg: { label: best.label, net: best.net },
    spolka: { label: cit.label, net: after(cit.net) },
    estonian: est ? { net: after(est.net) } : null,
    difference,
    verdict: Math.abs(difference) < ZOO_CLEAR_DIFFERENCE ? 'podobnie' : difference > 0 ? 'spolka' : 'jdg',
  }
}

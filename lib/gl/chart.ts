/**
 * Wzorcowy zakładowy plan kont dla spółek (układ rodzajowy, zespoły 0–8) z przypisaniem do pozycji
 * bilansu i rachunku zysków i strat (wariant porównawczy, załącznik nr 1 do ustawy o rachunkowości).
 * Księgowa może dodać konta i analityki (np. 402-1). Konto analityczne dziedziczy pozycje syntetyki.
 */

export type AccountType = 'aktywne' | 'pasywne' | 'aktywno-pasywne' | 'wynikowe' | 'pozabilansowe'

export interface ChartAccount {
  number: string
  name: string
  type: AccountType
  /** pozycja bilansu (klucz z BS_POSITIONS); dla kont rozrachunkowych o saldzie dwustronnym: aktywa / pasywa */
  bs?: string
  bsCredit?: string
  /** pozycja RZiS (klucz z PL_POSITIONS) */
  pl?: string
  /** konto rozrachunkowe z analityką kontrahentów */
  settlement?: boolean
}

export const DEFAULT_CHART: ChartAccount[] = [
  { number: '010', name: 'Środki trwałe', type: 'aktywne', bs: 'AA.II' },
  { number: '020', name: 'Wartości niematerialne i prawne', type: 'aktywne', bs: 'AA.I' },
  { number: '071', name: 'Umorzenie środków trwałych', type: 'pasywne', bs: 'AA.II' },
  { number: '072', name: 'Umorzenie WNiP', type: 'pasywne', bs: 'AA.I' },
  { number: '080', name: 'Środki trwałe w budowie', type: 'aktywne', bs: 'AA.II' },
  { number: '100', name: 'Kasa', type: 'aktywne', bs: 'AB.III' },
  { number: '130', name: 'Rachunek bankowy', type: 'aktywne', bs: 'AB.III' },
  { number: '139', name: 'Środki pieniężne w drodze', type: 'aktywne', bs: 'AB.III' },
  {
    number: '201',
    name: 'Rozrachunki z odbiorcami',
    type: 'aktywno-pasywne',
    bs: 'AB.II',
    bsCredit: 'PB.III',
    settlement: true,
  },
  {
    number: '202',
    name: 'Rozrachunki z dostawcami',
    type: 'aktywno-pasywne',
    bs: 'AB.II',
    bsCredit: 'PB.III',
    settlement: true,
  },
  { number: '221', name: 'VAT naliczony', type: 'aktywne', bs: 'AB.II' },
  { number: '222', name: 'VAT należny', type: 'pasywne', bsCredit: 'PB.III', bs: 'AB.II' },
  { number: '223', name: 'Rozliczenie VAT', type: 'aktywno-pasywne', bs: 'AB.II', bsCredit: 'PB.III' },
  {
    number: '225',
    name: 'Rozrachunki z US: PIT pracowników',
    type: 'aktywno-pasywne',
    bs: 'AB.II',
    bsCredit: 'PB.III',
  },
  { number: '226', name: 'Rozrachunki z US: CIT', type: 'aktywno-pasywne', bs: 'AB.II', bsCredit: 'PB.III' },
  { number: '229', name: 'Rozrachunki z ZUS', type: 'aktywno-pasywne', bs: 'AB.II', bsCredit: 'PB.III' },
  {
    number: '231',
    name: 'Rozrachunki z tytułu wynagrodzeń',
    type: 'aktywno-pasywne',
    bs: 'AB.II',
    bsCredit: 'PB.III',
    settlement: true,
  },
  {
    number: '234',
    name: 'Pozostałe rozrachunki z pracownikami',
    type: 'aktywno-pasywne',
    bs: 'AB.II',
    bsCredit: 'PB.III',
    settlement: true,
  },
  {
    number: '240',
    name: 'Pozostałe rozrachunki',
    type: 'aktywno-pasywne',
    bs: 'AB.II',
    bsCredit: 'PB.III',
    settlement: true,
  },
  {
    number: '249',
    name: 'Rozrachunki do wyjaśnienia',
    type: 'aktywno-pasywne',
    bs: 'AB.II',
    bsCredit: 'PB.III',
    settlement: true,
  },
  { number: '300', name: 'Rozliczenie zakupu', type: 'aktywno-pasywne', bs: 'AB.I', bsCredit: 'PB.III' },
  { number: '310', name: 'Materiały', type: 'aktywne', bs: 'AB.I' },
  { number: '330', name: 'Towary', type: 'aktywne', bs: 'AB.I' },
  { number: '400', name: 'Amortyzacja', type: 'wynikowe', pl: 'B.I' },
  { number: '401', name: 'Zużycie materiałów i energii', type: 'wynikowe', pl: 'B.II' },
  { number: '402', name: 'Usługi obce', type: 'wynikowe', pl: 'B.III' },
  { number: '403', name: 'Podatki i opłaty', type: 'wynikowe', pl: 'B.IV' },
  { number: '404', name: 'Wynagrodzenia', type: 'wynikowe', pl: 'B.V' },
  { number: '405', name: 'Ubezpieczenia społeczne i inne świadczenia', type: 'wynikowe', pl: 'B.VI' },
  { number: '409', name: 'Pozostałe koszty rodzajowe', type: 'wynikowe', pl: 'B.VII' },
  { number: '640', name: 'Rozliczenia międzyokresowe kosztów czynne', type: 'aktywne', bs: 'AB.IV' },
  { number: '700', name: 'Przychody ze sprzedaży produktów i usług', type: 'wynikowe', pl: 'A.I' },
  { number: '730', name: 'Przychody ze sprzedaży towarów i materiałów', type: 'wynikowe', pl: 'A.IV' },
  { number: '731', name: 'Wartość sprzedanych towarów i materiałów', type: 'wynikowe', pl: 'B.VIII' },
  { number: '750', name: 'Przychody finansowe', type: 'wynikowe', pl: 'G' },
  { number: '751', name: 'Koszty finansowe', type: 'wynikowe', pl: 'H' },
  { number: '760', name: 'Pozostałe przychody operacyjne', type: 'wynikowe', pl: 'D' },
  { number: '761', name: 'Pozostałe koszty operacyjne', type: 'wynikowe', pl: 'E' },
  { number: '800', name: 'Kapitał zakładowy', type: 'pasywne', bsCredit: 'PA.I', bs: 'PA.I' },
  { number: '810', name: 'Kapitał zapasowy', type: 'pasywne', bsCredit: 'PA.II', bs: 'PA.II' },
  {
    number: '820',
    name: 'Rozliczenie wyniku finansowego (lata ubiegłe)',
    type: 'aktywno-pasywne',
    bsCredit: 'PA.VI',
    bs: 'PA.VI',
  },
  {
    number: '840',
    name: 'Rezerwy i rozliczenia międzyokresowe przychodów',
    type: 'pasywne',
    bsCredit: 'PB.I',
    bs: 'PB.I',
  },
  { number: '860', name: 'Wynik finansowy', type: 'aktywno-pasywne', bsCredit: 'PA.VII', bs: 'PA.VII' },
  { number: '870', name: 'Podatek dochodowy', type: 'wynikowe', pl: 'L' },
]

/**
 * Pozycje bilansu (uproszczony układ jednostek małych, pełne nazwy pozycji głównych).
 * `extra`: rzadkie pozycje bez konta we wzorcowym planie kont – ekran pokazuje je tylko, gdy mają kwotę.
 */
export const BS_POSITIONS: { key: string; side: 'A' | 'P'; label: string; extra?: boolean }[] = [
  { key: 'AA.I', side: 'A', label: 'A.I. Wartości niematerialne i prawne' },
  { key: 'AA.II', side: 'A', label: 'A.II. Rzeczowe aktywa trwałe' },
  { key: 'AA.III', side: 'A', label: 'A.III. Należności długoterminowe' },
  { key: 'AA.IV', side: 'A', label: 'A.IV. Inwestycje długoterminowe' },
  { key: 'AA.V', side: 'A', label: 'A.V. Długoterminowe rozliczenia międzyokresowe', extra: true },
  { key: 'AB.I', side: 'A', label: 'B.I. Zapasy' },
  { key: 'AB.II', side: 'A', label: 'B.II. Należności krótkoterminowe' },
  { key: 'AB.III', side: 'A', label: 'B.III. Inwestycje krótkoterminowe (środki pieniężne)' },
  { key: 'AB.IV', side: 'A', label: 'B.IV. Krótkoterminowe rozliczenia międzyokresowe' },
  { key: 'AC', side: 'A', label: 'C. Należne wpłaty na kapitał (fundusz) podstawowy', extra: true },
  { key: 'AD', side: 'A', label: 'D. Udziały (akcje) własne', extra: true },
  { key: 'PA.I', side: 'P', label: 'A.I. Kapitał (fundusz) podstawowy' },
  { key: 'PA.II', side: 'P', label: 'A.II. Kapitał (fundusz) zapasowy' },
  { key: 'PA.III', side: 'P', label: 'A.III. Kapitał (fundusz) z aktualizacji wyceny', extra: true },
  { key: 'PA.IV', side: 'P', label: 'A.IV. Pozostałe kapitały (fundusze) rezerwowe', extra: true },
  { key: 'PA.VI', side: 'P', label: 'A.VI. Zysk (strata) z lat ubiegłych' },
  { key: 'PA.VII', side: 'P', label: 'A.VII. Zysk (strata) netto' },
  {
    key: 'PA.VIII',
    side: 'P',
    label: 'Odpisy z zysku netto w ciągu roku obrotowego (wielkość ujemna)',
    extra: true,
  },
  { key: 'PB.I', side: 'P', label: 'B.I. Rezerwy na zobowiązania' },
  { key: 'PB.II', side: 'P', label: 'B.II. Zobowiązania długoterminowe' },
  { key: 'PB.III', side: 'P', label: 'B.III. Zobowiązania krótkoterminowe' },
  { key: 'PB.IV', side: 'P', label: 'B.IV. Rozliczenia międzyokresowe' },
]

/** Rachunek zysków i strat, wariant porównawczy. sign: +1 przychód (saldo Ma), −1 koszt (saldo Wn). */
export const PL_POSITIONS: { key: string; label: string; sign: 1 | -1; extra?: boolean }[] = [
  { key: 'A.I', label: 'A.I. Przychody netto ze sprzedaży produktów i usług', sign: 1 },
  { key: 'A.II', label: 'A.II. Zmiana stanu produktów (zmniejszenie z minusem)', sign: 1, extra: true },
  { key: 'A.III', label: 'A.III. Koszt wytworzenia produktów na własne potrzeby', sign: 1, extra: true },
  { key: 'A.IV', label: 'A.IV. Przychody netto ze sprzedaży towarów i materiałów', sign: 1 },
  { key: 'B.I', label: 'B.I. Amortyzacja', sign: -1 },
  { key: 'B.II', label: 'B.II. Zużycie materiałów i energii', sign: -1 },
  { key: 'B.III', label: 'B.III. Usługi obce', sign: -1 },
  { key: 'B.IV', label: 'B.IV. Podatki i opłaty', sign: -1 },
  { key: 'B.V', label: 'B.V. Wynagrodzenia', sign: -1 },
  { key: 'B.VI', label: 'B.VI. Ubezpieczenia społeczne i inne świadczenia', sign: -1 },
  { key: 'B.VII', label: 'B.VII. Pozostałe koszty rodzajowe', sign: -1 },
  { key: 'B.VIII', label: 'B.VIII. Wartość sprzedanych towarów i materiałów', sign: -1 },
  { key: 'D', label: 'D. Pozostałe przychody operacyjne', sign: 1 },
  { key: 'E', label: 'E. Pozostałe koszty operacyjne', sign: -1 },
  { key: 'G', label: 'G. Przychody finansowe', sign: 1 },
  { key: 'H', label: 'H. Koszty finansowe', sign: -1 },
  { key: 'L', label: 'L. Podatek dochodowy', sign: -1 },
]

/** Konto syntetyczne (pierwszy segment numeru, np. 402-1-3 → 402). */
export const synthetic = (number: string) => number.split(/[-.\s]/)[0]

/** Konto kosztów dla kategorii KPiR faktury zakupu (schemat automatyczny). */
export const COST_ACCOUNT_BY_CATEGORY: Record<string, string> = {
  goods: '731',
  purchase_side_costs: '731',
  salaries: '404',
  other_expenses: '402',
  car_mixed: '409',
  car_business: '409',
  rnd: '402',
  no_vat_deduction: '402',
  fixed_asset: '080',
  not_tax_cost: '409',
}

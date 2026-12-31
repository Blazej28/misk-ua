/**
 * Samochód osobowy i amortyzacja jednorazowa w ewidencji środków trwałych.
 * Czyste funkcje, bez bazy – używa ich formularz „Środki trwałe” (testy: tests/st-limit-samochodu.test.ts).
 *
 * Limit wartości samochodu osobowego (art. 16 ust. 1 pkt 4 ustawy o CIT, art. 23 ust. 1 pkt 4 ustawy o PIT):
 * od 2026 – 225 000 zł elektryczny / wodorowy, 150 000 zł emisja CO2 poniżej 50 g/km, 100 000 zł pozostałe;
 * auto wprowadzone do ewidencji środków trwałych przed 1.01.2026 – dotychczasowe 150 000 zł (elektryczne 225 000 zł),
 * art. 30 ustawy z 2.12.2021 (Dz.U. 2021 poz. 2269); stanowisko MF – odpowiedź na interpelację nr 13926 z 18.12.2025.
 */
export type CarKind = 'electric' | 'low_co2' | 'high_co2'

export const CAR_KIND_LABEL: Record<CarKind, string> = {
  electric: 'Elektryczny albo wodorowy',
  low_co2: 'Emisja CO2 poniżej 50 g/km (np. hybryda plug-in)',
  high_co2: 'Emisja CO2 50 g/km i więcej (spalinowy, zwykła hybryda)',
}

export const NEW_CAR_LIMITS_FROM = '2026-01-01'

/** Limit wartości dla kosztów (zł) wg rodzaju auta i daty wprowadzenia do ewidencji środków trwałych. */
export function carCostLimit(kind: CarKind, enteredOn: string | null | undefined): number {
  if (kind === 'electric') return 225_000
  if (enteredOn && enteredOn.slice(0, 10) < NEW_CAR_LIMITS_FROM) return 150_000
  return kind === 'low_co2' ? 150_000 : 100_000
}

/** KŚT grupa 741 – samochody osobowe. */
export function isPassengerCarKst(kst: string | null | undefined): boolean {
  return String(kst ?? '')
    .replace(/\s/g, '')
    .startsWith('741')
}

/** Wartość, do której amortyzacja jednorazowa (niskocenny środek trwały) nie wymaga dodatkowych warunków. */
export const LOW_VALUE_LIMIT = 10_000

/**
 * Uwagi do formularza (sprawdzone w tekstach jednolitych: PIT Dz.U. 2026 poz. 592, CIT Dz.U. 2026 poz. 554):
 * – samochód osobowy bez limitu wartości,
 * – metoda „Jednorazowa” powyżej 10 000 zł: art. 22k ust. 7 PIT / 16k ust. 7 CIT (mały podatnik albo rok rozpoczęcia
 *   działalności, grupy 3–8 KŚT bez samochodów osobowych, do 50 000 euro rocznie, de minimis) albo art. 22k ust. 14 /
 *   16k ust. 14 (fabrycznie nowe środki z grup 3–6 i 8, do 100 000 zł rocznie),
 * – metoda degresywna: tylko grupy 3–6 i 8 oraz środki transportu bez samochodów osobowych (art. 22k ust. 1 / 16k ust. 1).
 * Ostrzeżenia, nie blokada – uprawnienie potwierdza księgowa.
 */
export function assetFormWarnings(a: {
  kind: string
  kst: string | null | undefined
  method: string
  initial_value: number
  cost_limit: number | null
}): string[] {
  if (a.kind !== 'st') return []
  const out: string[] = []
  const car = isPassengerCarKst(a.kst)
  const group = String(a.kst ?? '')
    .replace(/\s/g, '')
    .charAt(0)
  if (car && !(a.cost_limit && a.cost_limit > 0) && a.initial_value > 100_000)
    out.push(
      'Samochód osobowy (KŚT 741) bez „Limitu wartości”: odpisy liczą się w koszty w całości. Wybierz rodzaj auta – limit to 100 000, 150 000 albo 225 000 грн.',
    )
  if (a.method === 'one_time' && a.initial_value > LOW_VALUE_LIMIT) {
    if (car)
      out.push(
        'Samochodu osobowego nie amortyzuje się jednorazowo (ani w ramach de minimis, ani jako nowego środka do 100 000 грн) – wybierz metodę liniową.',
      )
    else if (group && !'345678'.includes(group))
      out.push('Jednorazowo powyżej 10 000 грн można amortyzować tylko środki trwałe z grup 3–8 KŚT – sprawdź metodę.')
    else if (group === '7')
      out.push(
        'Środek transportu powyżej 10 000 грн jednorazowo: tylko mały podatnik albo firma w roku rozpoczęcia działalności, do 50 000 euro rocznie łącznie (pomoc de minimis) – potwierdź z księgową.',
      )
    else
      out.push(
        'Jednorazowo powyżej 10 000 грн: mały podatnik albo firma w roku rozpoczęcia działalności – do 50 000 euro rocznie (pomoc de minimis), albo każda firma – fabrycznie nowy środek z grup 3–6 i 8, do 100 000 грн rocznie. Potwierdź z księgową, z której podstawy korzystasz.',
      )
  }
  if (a.method === 'degressive' && (car || (group && !'345678'.includes(group))))
    out.push(
      car
        ? 'Samochodu osobowego nie amortyzuje się metodą degresywną – wybierz metodę liniową.'
        : 'Metoda degresywna jest tylko dla maszyn i urządzeń z grup 3–6 i 8 KŚT oraz środków transportu (bez samochodów osobowych).',
    )
  return out
}

/**
 * Ponowny autozapis do PPK w 2027 r. (art. 23 ust. 5 ustawy o PPK): co 4 lata pracodawca wznawia wpłaty osobom,
 * które zrezygnowały. Deklaracje rezygnacji złożone przed 1.03.2027 przestają działać. Informacja dla pracowników
 * do końca lutego 2027 (28.02 to niedziela – bezpiecznie do 26.02), wpłaty od 1.04.2027 (z wynagrodzeń za marzec,
 * przekazanie do 15.04). Osoby 55–69 lat: wpłaty tylko na ich wniosek; 70+: bez autozapisu.
 */

export const REENROL = {
  year: 2027,
  infoBy: '2027-02-26',
  infoLegalBy: '2027-02-28',
  newResignFrom: '2027-03-01',
  restartFrom: '2027-04-01',
  transferBy: '2027-04-15',
  next: 2031,
}

export type ReenrolGroup = 'auto' | 'on_request' | 'excluded' | 'unknown'

export const GROUP_LABEL: Record<ReenrolGroup, string> = {
  auto: 'wpłaty wznowione automatycznie od 1.04.2027',
  on_request: '55–69 lat: wpłaty tylko na wniosek złożony do 28.02.2027',
  excluded: '70 lat lub więcej: bez autozapisu',
  unknown: 'brak daty urodzenia – uzupełnij PESEL',
}

/** Wiek w pełnych latach w dniu `on`. */
export function ageOn(birth: string, on: string): number {
  const [by, bm, bd] = birth.split('-').map(Number)
  const [y, m, d] = on.split('-').map(Number)
  return y - by - (m < bm || (m === bm && d < bd) ? 1 : 0)
}

/** Grupa przy autozapisie – liczona na dzień przed 1.04.2027 (ukończone przed tą datą). */
export function reenrolGroup(birth: string | null): ReenrolGroup {
  if (!birth || !/^\d{4}-\d{2}-\d{2}$/.test(birth)) return 'unknown'
  const age = ageOn(birth, '2027-03-31')
  if (age >= 70) return 'excluded'
  if (age >= 55) return 'on_request'
  return 'auto'
}

export function noticeText(opts: { company: string; employee: string; group: ReenrolGroup }) {
  const base =
    `Szanowna Pani / Szanowny Panie ${opts.employee},\n\n` +
    `zgodnie z art. 23 ust. 5 ustawy z 4 października 2018 r. o pracowniczych planach kapitałowych informujemy, że ` +
    `${opts.company} od 1 kwietnia 2027 r. ponownie dokonuje wpłat do PPK za osoby, które wcześniej złożyły deklarację rezygnacji z dokonywania wpłat. ` +
    `Deklaracje złożone przed 1 marca 2027 r. przestają obowiązywać.\n\n`
  if (opts.group === 'on_request')
    return (
      base +
      `Ponieważ ukończył(a) Pan/Pani 55 lat, wpłaty zostaną wznowione wyłącznie na Pana/Pani wniosek złożony pracodawcy do 28 lutego 2027 r. ` +
      `Bez wniosku wpłaty nie będą dokonywane.\n\n`
    )
  return (
    base +
    `Wpłaty zostaną naliczone od wynagrodzenia wypłaconego od 1 kwietnia 2027 r. (wpłata podstawowa 2% wynagrodzenia, pracodawca 1,5%). ` +
    `Jeśli nie chce Pan/Pani oszczędzać w PPK, może Pan/Pani złożyć nową deklarację rezygnacji – najwcześniej 1 marca 2027 r. ` +
    `Wpłaty można w każdej chwili ponownie wznowić wnioskiem.\n\n`
  )
}

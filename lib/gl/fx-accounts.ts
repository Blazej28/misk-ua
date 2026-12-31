/**
 * Konta zrealizowanych różnic kursowych (przychód i koszt podatkowy – art. 15a ustawy o CIT).
 * Osobno od wyceny bilansowej (750-WYC / 751-WYC), która podatkowo jest neutralna.
 */
export const FX_REALIZED_GAIN = '750-RK'
export const FX_REALIZED_LOSS = '751-RK'
export const FX_REALIZED_ACCOUNTS = [
  { number: FX_REALIZED_GAIN, name: 'Dodatnie różnice kursowe zrealizowane', type: 'wynikowe', pl_position: 'G' },
  { number: FX_REALIZED_LOSS, name: 'Ujemne różnice kursowe zrealizowane', type: 'wynikowe', pl_position: 'H' },
] as const

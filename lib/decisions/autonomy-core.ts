/**
 * Silnik uczenia MiSK – etapy autonomii (Accounting Intelligence 360, pkt 11) i kryteria gotowości.
 *
 * Program NIGDY nie przechodzi sam między etapami. Kryteria tylko pokazują, czy obszar mógłby być rozważony
 * przez właściciela do kolejnego etapu; zmiana etapu to osobna decyzja człowieka i osobna zmiana w programie.
 */
import type { Bucket } from './stats-core'

export const AUTONOMY_STAGES: { stage: number; name: string; text: string }[] = [
  { stage: 1, name: 'Podpowiedzi', text: 'AI tylko podpowiada, każdą propozycję zatwierdza księgowa.' },
  {
    stage: 2,
    name: 'Uczenie z decyzji',
    text: 'Rejestr decyzji, skuteczność, kalibracja pewności, wiedza zatwierdzana poziomami. Księgowa decyduje zawsze.',
  },
  {
    stage: 3,
    name: 'Automatyczne propozycje zatwierdzane zbiorczo',
    text: 'Proste, sprawdzone przypadki przygotowane do zbiorczego zatwierdzenia przez księgową.',
  },
  {
    stage: 4,
    name: 'Automat z kontrolą wyrywkową',
    text: 'Wybrane przypadki niskiego ryzyka księgowane automatycznie, księgowa kontroluje próbkę.',
  },
  {
    stage: 5,
    name: 'Pełna automatyzacja wybranych obszarów',
    text: 'Tylko obszary z długą, niezależnie potwierdzoną skutecznością; człowiek nadzoruje wyjątki.',
  },
]

/** Obecny etap programu – zmienia go wyłącznie właściciel (zmiana kodu), nigdy statystyka. */
export const CURRENT_AUTONOMY_STAGE = 2

export interface ReadinessCriterion {
  key: string
  label: string
  met: boolean
  value: string
}

/**
 * Kryteria gotowości obszaru do rozważenia kolejnego etapu: ≥200 rozstrzygniętych przypadków,
 * ≥98% zgodności z księgowymi, ≥50 niezależnie sprawdzonych z ≥99% potwierdzonych, 0 błędów po zatwierdzeniu
 * w 90 dni, brak otwartych konfliktów.
 */
export function readiness(
  year: Bucket,
  last90: Bucket | null,
  openConflicts: number,
): { ready: boolean; criteria: ReadinessCriterion[] } {
  const decided = year.approved + year.corrected + year.rejected
  const agreement = decided ? year.approved / decided : 0
  const indep = year.independentChecked ? year.independentConfirmed / year.independentChecked : 0
  const errors90 = last90?.errorsAfterApproval ?? 0
  const pct = (v: number) => `${Math.round(v * 1000) / 10}%`
  const criteria: ReadinessCriterion[] = [
    { key: 'cases', label: 'Co najmniej 200 rozstrzygniętych przypadków', met: decided >= 200, value: String(decided) },
    {
      key: 'agreement',
      label: 'Zgodność z księgowymi co najmniej 98%',
      met: decided >= 200 && agreement >= 0.98,
      value: decided ? `${year.approved} z ${decided}` : '—',
    },
    {
      key: 'independent',
      label: 'Co najmniej 50 niezależnie sprawdzonych, z tego 99% potwierdzonych',
      met: year.independentChecked >= 50 && indep >= 0.99,
      value: year.independentChecked
        ? `${year.independentConfirmed} z ${year.independentChecked}${year.independentChecked >= 30 ? ` (${pct(indep)})` : ''}`
        : '—',
    },
    { key: 'errors', label: 'Brak błędów po zatwierdzeniu w 90 dni', met: errors90 === 0, value: String(errors90) },
    {
      key: 'conflicts',
      label: 'Brak otwartych konfliktów decyzji',
      met: openConflicts === 0,
      value: String(openConflicts),
    },
  ]
  return { ready: criteria.every(c => c.met), criteria }
}

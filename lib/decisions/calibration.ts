/**
 * Silnik uczenia MiSK – etap C: kalibracja poziomu pewności.
 *
 * Pewność NIE wynika z deklaracji modelu AI. Składniki (każdy 0–1):
 * - jakość źródła (status reguły: sprawdzone w Dz.U. > stanowisko MF > robocza interpretacja > niesprawdzone),
 * - aktualność źródła (kiedy ostatnio sprawdzono przepis),
 * - kompletność danych przypadku,
 * - jednoznaczność przepisu,
 * - podobne przypadki zweryfikowane (liczba decyzji w tej samej regule),
 * - historyczna skuteczność (zgodność z księgowymi, wygładzona – mało danych = blisko 50%),
 * - zgodność niezależnych specjalistów (gdy były niezależne kontrole),
 * - rozbieżności między księgowymi i błędy wykryte po zatwierdzeniu (obniżają),
 * - wyjątki od reguły, które mogą dotyczyć przypadku,
 * - zmiana przepisów (nowe brzmienie od niedawna albo zmiana w ciągu 90 dni),
 * - ryzyko finansowe (kwota, której dotyczy decyzja),
 * - deklaracja modelu – tylko z małą wagą.
 * Progi bezpieczeństwa: niepełne dane albo niesprawdzone źródło → najwyżej „niski”; mniej niż 5 podobnych decyzji,
 * robocza interpretacja, zmiana przepisów, możliwy wyjątek albo wysokie ryzyko finansowe → najwyżej „średni”.
 * Procent pokazujemy dopiero od 30 rozstrzygniętych przypadków i zawsze z przedziałem (bez fałszywej precyzji).
 */
import { STATUS_LABEL, type VerificationStatus } from '@/lib/legal/rules'
import { MIN_CASES_FOR_PERCENT, rateText } from './stats-core'

/** Próg wysokiego ryzyka finansowego (zł) – do potwierdzenia przez właściciela. */
export const HIGH_RISK_AMOUNT = 1005

export type ConfidenceLabel = 'wysoki' | 'średni' | 'niski'

export interface CalibrationInput {
  ruleStatus: VerificationStatus
  /** data ostatniego sprawdzenia przepisu RRRR-MM-DD */
  checkedAt?: string | null
  /** dzisiaj RRRR-MM-DD */
  today: string
  /** 0–1: ile potrzebnych danych przypadku jest (1 = wszystkie) */
  dataCompleteness: number
  /** 0–1: czy przepis rozstrzyga przypadek wprost (1) czy wymaga interpretacji (0) */
  ruleClarity: number
  /** historia w tej samej regule i rodzaju przypadku (wszystkie firmy, tylko liczby) */
  history: {
    decided: number
    approved: number
    corrected: number
    rejected: number
    errorsAfterApproval: number
    independentChecked: number
    independentConfirmed: number
  }
  /** pewność zadeklarowana przez model AI (0–1), jeśli jest */
  modelSelfReport?: number | null
  /** ile znanych wyjątków od reguły może dotyczyć przypadku (0 = żaden) */
  possibleExceptions?: number
  /** od kiedy obowiązuje obecne brzmienie przepisu i kiedy zmienia się następne (RRRR-MM-DD) */
  law?: { effectiveFrom?: string | null; nextChange?: string | null }
  /** kwota (zł), której dotyczy decyzja – skutek błędu */
  amountAtRisk?: number | null
}

export interface CalibrationFactor {
  key: string
  label: string
  value: number
  weight: number
  note: string
}

export interface Calibration {
  score: number
  label: ConfidenceLabel
  factors: CalibrationFactor[]
  caps: string[]
  /** liczba rozstrzygniętych podobnych przypadków (zatwierdzone + poprawione + odrzucone) */
  cases: number
  /** czy wolno pokazać procent (od 30 przypadków) */
  percentAllowed: boolean
  /** tekst dla użytkownika: poziom słowami i liczba przypadków, procent z przedziałem tylko od 30 przypadków */
  display: string
}

/** Ocena składnika słowami – bez procentów, żeby nie udawać precyzji. */
export function factorWord(v: number): string {
  return v >= 0.8 ? 'dobrze' : v >= 0.5 ? 'częściowo' : 'słabo'
}

const SOURCE_QUALITY: Record<VerificationStatus, number> = {
  VERIFIED: 1,
  OFFICIAL_GUIDANCE: 0.7,
  INTERPRETATION_PENDING: 0.4,
  PENDING_LEGAL_CONFIRMATION: 0.3,
  NOT_VERIFIED: 0.1,
}

const clamp = (v: number) => Math.max(0, Math.min(1, Number.isFinite(v) ? v : 0))
const pct = (v: number) => `${Math.round(v * 100)}%`
const RANK: Record<ConfidenceLabel, number> = { niski: 0, średni: 1, wysoki: 2 }
const minLabel = (a: ConfidenceLabel, b: ConfidenceLabel) => (RANK[a] <= RANK[b] ? a : b)

export function calibrateConfidence(i: CalibrationInput): Calibration {
  const h = i.history
  const days = i.checkedAt
    ? Math.max(0, (Date.parse(i.today + 'T00:00:00Z') - Date.parse(i.checkedAt + 'T00:00:00Z')) / 86_400_000)
    : 9999
  const freshness = days <= 90 ? 1 : days <= 365 ? 0.7 : days <= 730 ? 0.4 : 0.1
  const similar = h.decided / (h.decided + 10)
  // wygładzenie Laplace'a: bez historii 50%, każda decyzja przesuwa w stronę rzeczywistej zgodności
  const agreement = (h.approved + 1) / (h.approved + h.corrected + h.rejected + 2)
  const errorRate = h.approved + h.corrected > 0 ? h.errorsAfterApproval / (h.approved + h.corrected) : 0
  const disagreement = h.decided > 0 ? (h.corrected + h.rejected) / h.decided : 0
  const independent = h.independentChecked > 0 ? (h.independentConfirmed + 1) / (h.independentChecked + 2) : null
  const dayDiff = (a: string, b: string) => (Date.parse(a + 'T00:00:00Z') - Date.parse(b + 'T00:00:00Z')) / 86_400_000
  const sinceChange = i.law?.effectiveFrom ? dayDiff(i.today, i.law.effectiveFrom) : null
  const toNext = i.law?.nextChange ? dayDiff(i.law.nextChange, i.today) : null
  // przepis wchodzi w życie w ciągu 90 dni albo obowiązuje krócej niż rok, albo zbliża się kolejna zmiana
  const lawUnstable =
    (sinceChange != null && sinceChange > -90 && sinceChange < 365) || (toNext != null && toNext >= 0 && toNext <= 90)
  const exc = Math.max(0, i.possibleExceptions ?? 0)
  const amount = Math.abs(i.amountAtRisk ?? 0)
  const highRisk = amount >= HIGH_RISK_AMOUNT

  const factors: CalibrationFactor[] = [
    {
      key: 'source',
      label: 'Jakość źródła',
      value: SOURCE_QUALITY[i.ruleStatus],
      weight: 0.2,
      note: STATUS_LABEL[i.ruleStatus],
    },
    {
      key: 'freshness',
      label: 'Aktualność źródła',
      value: freshness,
      weight: 0.05,
      note: i.checkedAt ? `sprawdzono ${i.checkedAt}` : 'brak daty sprawdzenia',
    },
    {
      key: 'data',
      label: 'Kompletność danych',
      value: clamp(i.dataCompleteness),
      weight: 0.15,
      note: pct(clamp(i.dataCompleteness)),
    },
    {
      key: 'clarity',
      label: 'Jednoznaczność przepisu',
      value: clamp(i.ruleClarity),
      weight: 0.15,
      note: i.ruleClarity >= 0.8 ? 'przepis rozstrzyga wprost' : 'wymaga interpretacji',
    },
    {
      key: 'similar',
      label: 'Podobne przypadki',
      value: similar,
      weight: 0.1,
      note: `${h.decided} decyzji w tej regule`,
    },
    {
      key: 'history',
      label: 'Historyczna zgodność z księgowymi',
      value: agreement,
      weight: 0.15,
      note: h.decided
        ? `${h.approved} z ${h.approved + h.corrected + h.rejected} zatwierdzonych bez zmian`
        : 'brak historii',
    },
    {
      key: 'consistency',
      label: 'Brak rozbieżności i błędów po zatwierdzeniu',
      value: clamp(1 - disagreement * 0.5 - errorRate * 2),
      weight: 0.1,
      note: `${h.corrected + h.rejected} poprawek/odrzuceń, ${h.errorsAfterApproval} błędów po zatwierdzeniu`,
    },
  ]
  if (independent != null)
    factors.push({
      key: 'independent',
      label: 'Zgodność niezależnych specjalistów',
      value: independent,
      weight: 0.1,
      note: `${h.independentConfirmed} z ${h.independentChecked} potwierdzonych`,
    })
  factors.push(
    {
      key: 'exceptions',
      label: 'Wyjątki od reguły',
      value: exc === 0 ? 1 : exc === 1 ? 0.5 : 0.2,
      weight: 0.05,
      note: exc === 0 ? 'nie widać wyjątku dla tego przypadku' : `może dotyczyć ${exc} wyjątek/wyjątków`,
    },
    {
      key: 'law_change',
      label: 'Stabilność przepisów',
      value: lawUnstable ? 0.3 : 1,
      weight: 0.05,
      note: lawUnstable
        ? `przepis nowy albo zmienia się${i.law?.nextChange ? ` (${i.law.nextChange})` : i.law?.effectiveFrom ? ` (od ${i.law.effectiveFrom})` : ''}`
        : 'bez niedawnych ani bliskich zmian',
    },
    {
      key: 'financial_risk',
      label: 'Ryzyko finansowe',
      value: highRisk ? 0.4 : 1,
      weight: 0.05,
      note: amount
        ? `${highRisk ? 'wysokie' : 'niskie'} – decyzja dotyczy ok. ${Math.round(amount)} грн`
        : 'brak kwoty',
    },
  )
  if (i.modelSelfReport != null)
    factors.push({
      key: 'model',
      label: 'Deklaracja modelu AI',
      value: clamp(i.modelSelfReport),
      weight: 0.05,
      note: 'mała waga – model nie ocenia sam siebie',
    })

  const wSum = factors.reduce((s, f) => s + f.weight, 0)
  const score = Math.round((factors.reduce((s, f) => s + f.value * f.weight, 0) / wSum) * 1000) / 1000
  let label: ConfidenceLabel = score >= 0.8 ? 'wysoki' : score >= 0.55 ? 'średni' : 'niski'
  const caps: string[] = []
  if (i.dataCompleteness < 0.8) {
    label = minLabel(label, 'niski')
    caps.push('niepełne dane – najwyżej niski')
  }
  if (i.ruleStatus === 'NOT_VERIFIED' || i.ruleStatus === 'PENDING_LEGAL_CONFIRMATION') {
    label = minLabel(label, 'niski')
    caps.push('źródło niesprawdzone albo tymczasowe – najwyżej niski')
  }
  if (i.ruleStatus === 'INTERPRETATION_PENDING' || i.ruleClarity < 0.5) {
    label = minLabel(label, 'średni')
    caps.push('przepis wymaga interpretacji – najwyżej średni')
  }
  if (h.decided < 5) {
    label = minLabel(label, 'średni')
    caps.push('mniej niż 5 podobnych decyzji – najwyżej średni')
  }
  if (errorRate > 0.1) {
    label = minLabel(label, 'niski')
    caps.push('ponad 10% błędów po zatwierdzeniu – najwyżej niski')
  }
  if (exc > 0) {
    label = minLabel(label, 'średni')
    caps.push('możliwy wyjątek od reguły – najwyżej średni')
  }
  if (lawUnstable) {
    label = minLabel(label, 'średni')
    caps.push('przepis nowy albo zmienia się – najwyżej średni')
  }
  if (highRisk) {
    label = minLabel(label, 'średni')
    caps.push(`kwota od ${HIGH_RISK_AMOUNT} грн – najwyżej średni, decyzja zawsze po stronie księgowej`)
  }
  const cases = h.approved + h.corrected + h.rejected
  const percentAllowed = cases >= MIN_CASES_FOR_PERCENT
  const display = `${label} – ${
    cases === 0
      ? 'brak podobnych rozstrzygniętych przypadków'
      : percentAllowed
        ? `zgodność z księgowymi ${rateText(h.approved, cases)}`
        : `${cases} podobnych przypadków, za mało na procent`
  }`
  return { score, label, factors, caps, cases, percentAllowed, display }
}

/**
 * Zamknięcie miesiąca krok po kroku (Rozliczenie miesiąca, tryb księgowej).
 * Każdy krok liczy się sam z danych, które program już ma; „Dalej” prowadzi do pierwszego niezrobionego.
 *
 * Zielono jest tylko to, co sprawdzone (audyt 22.12.2026 UX-07): dane, których nie udało się wczytać (null),
 * to „nie wiadomo”, a nie zero; krok, którego nie da się dokończyć przez inny brak, jest „zablokowany”.
 */

export type StepState = 'done' | 'partial' | 'todo' | 'na' | 'blocked' | 'unknown'

/** null = nie udało się sprawdzić (błąd zapytania), nigdy „zero”. */
export interface StepFacts {
  /** Otwarte pozycje z Listy braków za miesiąc */
  openMissing: number | null
  /** Propozycje „MiSKa proponuje” (faktury, które mogły umknąć) */
  czuwanie: number | null
  /** Faktury z miesiąca bez księgowania (KSeF i zdjęcia) */
  unbooked: number | null
  /** Zdjęcia faktur czekające na sprawdzenie: z datą z miesiąca albo jeszcze bez daty */
  photosPending: number | null
  /** Dokumenty z miesiąca (faktury, paragony), z których program nie odczytał kwot – nie ma ich w wyniku */
  unreadDocs: number | null
  /** Operacje bankowe z miesiąca widoczne dla księgowej */
  bankTotal: number | null
  /** …z tego bez pokrycia w fakturach */
  bankUncovered: number | null
  /** Czy do rozliczenia potrzebny jest wyciąg (pełna księgowość); null = nie ustawiono formy księgowości */
  bankNeeded: boolean | null
  /** Rachunki firmy, których właściciel nie pokazuje tej osobie */
  bankHidden: number
  /** Każdy rachunek ma wgrany wyciąg za miesiąc; null = nie udało się sprawdzić */
  bankStatements: boolean | null
  vatPayer: boolean | null
  /** Plik JPK_V7 za miesiąc zapisany */
  jpkGenerated: boolean | null
  /** JPK_V7 wysłany do MF (status: wysłany albo z UPO) */
  jpkSent: boolean | null
  /** JPK_V7 z UPO */
  jpkUpo: boolean | null
  /** Kwoty podatków i ZUS za miesiąc (tax_obligations) */
  obligations: number | null
  /** …z tego wysłane klientowi */
  obligationsSent: number | null
  closed: boolean | null
}

export interface ClosingStep {
  key: 'docs' | 'booked' | 'bank' | 'jpk' | 'amounts' | 'close'
  label: string
  state: StepState
  detail: string
  href: string | null
}

const n = (k: number, one: string, few: string, many: string) => {
  const m10 = k % 10
  const m100 = k % 100
  const w = m10 === 1 && m100 !== 11 ? one : m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14) ? few : many
  return `${k} ${w}`
}

/** Karta „Faktury ze zdjęć do zatwierdzenia” */
const PHOTOS = '/invoices?tab=purchases'
/** Lista dokumentów firmy */
const UNREAD = '/all-documents'
const FAILED = 'Не вдалося перевірити, оновіть сторінку'
type Verdict = Pick<ClosingStep, 'state' | 'detail'>

function docsVerdict(f: StepFacts): Verdict {
  const issues = [
    f.openMissing ? `Бракує документів: ${n(f.openMissing, 'позиція', 'позиції', 'позицій')}` : '',
    f.czuwanie ? `MiSKA пропонує з’ясувати: ${n(f.czuwanie, 'рахунок', 'рахунки', 'рахунків')}` : '',
    f.photosPending ? `Фото на перевірку: ${f.photosPending}` : '',
    f.unreadDocs ? `Документи без розпізнаних сум: ${f.unreadDocs}` : '',
  ].filter(Boolean)
  if (issues.length) return { state: 'todo', detail: issues.join(' · ') }
  if (f.openMissing === null || f.czuwanie === null || f.photosPending === null || f.unreadDocs === null)
    return { state: 'unknown', detail: FAILED }
  return { state: 'done', detail: 'Усі документи є, перевіряти нічого' }
}

function bookedVerdict(f: StepFacts): Verdict {
  const photos = f.photosPending ?? 0
  if (f.unbooked === null) return { state: 'unknown', detail: FAILED }
  if (f.unbooked > 0)
    return {
      state: 'todo',
      detail:
        `Провести в обліку: ${n(f.unbooked, 'рахунок', 'рахунки', 'рахунків')}` +
        (photos ? ` · фото на перевірку: ${photos}` : ''),
    }
  if (photos) return { state: 'blocked', detail: `Спочатку перевірте фото рахунків: ${photos}` }
  if (f.unreadDocs) return { state: 'blocked', detail: `Спочатку доповніть документи без сум: ${f.unreadDocs}` }
  if (f.photosPending === null || f.unreadDocs === null) return { state: 'unknown', detail: FAILED }
  return { state: 'done', detail: 'Усі рахунки за місяць проведено' }
}

function bankVerdict(f: StepFacts): Verdict {
  if (f.bankTotal === null || f.bankUncovered === null) return { state: 'unknown', detail: FAILED }
  if (f.bankUncovered > 0)
    return { state: 'todo', detail: `Без документа: ${n(f.bankUncovered, 'операція', 'операції', 'операцій')}` }
  if (f.bankTotal > 0) {
    if (f.bankNeeded && f.bankHidden)
      return {
        state: 'partial',
        detail: `Видимі операції зіставлено, але ви не бачите ${n(f.bankHidden, 'рахунку', 'рахунків', 'рахунків')} компанії`,
      }
    return { state: 'done', detail: 'Кожна операція має рахунок або пояснення' }
  }
  if (f.bankNeeded === null)
    return {
      state: 'unknown',
      detail: 'Операцій немає. Вкажіть форму обліку компанії, щоб знати, чи потрібна виписка',
    }
  if (!f.bankNeeded)
    return { state: 'na', detail: 'Операцій з банку немає. За цієї форми обліку виписка не обов’язкова' }
  if (f.bankHidden) return { state: 'blocked', detail: 'Власник не показує вам рахунки компанії, попросіть доступ' }
  if (f.bankStatements === null) return { state: 'unknown', detail: FAILED }
  if (f.bankStatements) return { state: 'done', detail: 'Виписку завантажено, операцій у програмі немає' }
  return { state: 'unknown', detail: 'Немає виписки та операцій за цей місяць' }
}

function jpkVerdict(f: StepFacts): Verdict {
  if (f.vatPayer === null) return { state: 'unknown', detail: FAILED }
  if (!f.vatPayer) return { state: 'na', detail: 'Компанія не є платником ПДВ' }
  if (f.jpkUpo) return { state: 'done', detail: 'Подано, квитанція збережена' }
  if (f.jpkSent) return { state: 'partial', detail: 'Подано, очікуємо квитанцію' }
  if (f.jpkGenerated === null || f.jpkSent === null || f.jpkUpo === null) return { state: 'unknown', detail: FAILED }
  if (f.jpkGenerated) return { state: 'partial', detail: 'Дані збережено, ще не подано до ДПС' }
  return { state: 'todo', detail: 'Ще не підготовлено' }
}

function amountsVerdict(f: StepFacts): Verdict {
  if (f.obligations === null || f.obligationsSent === null) return { state: 'unknown', detail: FAILED }
  if (f.obligations === 0) return { state: 'todo', detail: 'Податки і внески за місяць ще не внесено' }
  if (f.obligationsSent >= f.obligations) return { state: 'done', detail: 'Клієнт отримав суми до сплати' }
  return {
    state: f.obligationsSent > 0 ? 'partial' : 'todo',
    detail: `Надіслано ${f.obligationsSent} з ${f.obligations}`,
  }
}

export function closingSteps(f: StepFacts, month: string): ClosingStep[] {
  const q = `month=${month}`
  const docs: ClosingStep = {
    key: 'docs',
    label: 'Усі документи',
    ...docsVerdict(f),
    href: f.openMissing ? `/braki?${q}` : f.photosPending ? PHOTOS : f.unreadDocs ? UNREAD : null,
  }
  const booked: ClosingStep = {
    key: 'booked',
    label: 'Рахунки проведено',
    ...bookedVerdict(f),
    href: f.unbooked === 0 && f.photosPending ? PHOTOS : f.unbooked === 0 && f.unreadDocs ? UNREAD : '/ksef',
  }
  const bank: ClosingStep = {
    key: 'bank',
    label: 'Банк зіставлено',
    ...bankVerdict(f),
    href: f.bankUncovered ? '/invoices/bank?filter=uncovered' : '/invoices/bank',
  }
  const jpk: ClosingStep = { key: 'jpk', label: 'Декларацію з ПДВ подано', ...jpkVerdict(f), href: '/invoices/vat' }
  const amounts: ClosingStep = {
    key: 'amounts',
    label: 'Суми надіслано клієнту',
    ...amountsVerdict(f),
    href: '/tax-obligations/klienci',
  }
  const waiting = closingBlockers([docs, booked, bank])
  const close: ClosingStep = {
    key: 'close',
    label: 'Місяць закрито',
    ...(f.closed === null
      ? { state: 'unknown', detail: FAILED }
      : f.closed
        ? { state: 'done', detail: 'Про зміни в документах програма повідомить' }
        : waiting.length
          ? { state: 'blocked', detail: `Спочатку: ${waiting.map(s => s.label.toLowerCase()).join(', ')}` }
          : { state: 'todo', detail: 'Кнопка «Закрити місяць» угорі' }),
    href: null,
  }
  return [docs, booked, bank, jpk, amounts, close]
}

const CLOSED_BY: ClosingStep['key'][] = ['docs', 'booked', 'bank']

/**
 * Co nie pozwala zamknąć miesiąca bez podania powodu: dokumenty, księgowanie albo bank, które nie są zrobione
 * ani „nie dotyczy”. JPK i kwoty dla klienta można dokończyć po zamknięciu.
 */
export const closingBlockers = (steps: ClosingStep[]): ClosingStep[] =>
  steps.filter(s => CLOSED_BY.includes(s.key) && s.state !== 'done' && s.state !== 'na')

/** Powód zamknięcia mimo braków: tyle znaków musi mieć. */
export const CLOSE_REASON_MIN = 10

/** Wyjątek zapisany razem z wynikiem miesiąca. */
export interface ClosingException {
  reason: string
  blockers: { key: string; label: string; detail: string }[]
  at: string
}

/** Kroki zrobione / do zrobienia (bez „nie dotyczy”). */
export function stepsProgress(steps: ClosingStep[]) {
  const counted = steps.filter(s => s.state !== 'na')
  return { done: counted.filter(s => s.state === 'done').length, total: counted.length }
}

/** Pierwszy krok, który nie jest zrobiony ani „nie dotyczy”. */
export function nextStep(steps: ClosingStep[]) {
  return steps.find(s => s.state !== 'done' && s.state !== 'na') ?? null
}

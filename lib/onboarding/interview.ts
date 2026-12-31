/**
 * Wywiad z nowym klientem (MISK-005, rozbudowa): tematy, które MiSKa musi poznać, zanim dobierze moduły.
 * Czysta logika (bez bazy i AI), testowana w tests/onboarding-interview.test.ts.
 *
 * - pierwszy opis musi mieć co najmniej MIN_DESCRIPTION_CHARS znaków,
 * - tematy wymagane (czynności i problemy) muszą paść w rozmowie, zanim da się pominąć pytania,
 * - MiSKa zadaje najwyżej MAX_QUESTIONS pytań, każde o jeden brakujący temat,
 * - gdy AI nie odpowie, pytania o brakujące tematy idą z gotowej listy (wywiad działa bez AI).
 */

export const MIN_DESCRIPTION_CHARS = 20
export const MAX_QUESTIONS = 6
/** Po tylu pytaniach „Pomiń pytania” działa nawet bez wymaganych tematów (klient nie utknie). */
export const SKIP_AFTER_QUESTIONS = 3

export type TopicKey = 'activities' | 'customers' | 'people' | 'assets' | 'problems' | 'wishes'

export interface Topic {
  key: TopicKey
  label: string
  /** Podpowiedź pod polem opisu. */
  hint: string
  /** Pytanie zapasowe, gdy AI nie odpowie. */
  question: string
  required: boolean
}

export const TOPICS: Topic[] = [
  {
    key: 'activities',
    label: 'Діяльність',
    hint: 'усі дії у фірмі крок за кроком: від запиту клієнта, через виконання послуги чи відвантаження товару, до рахунку та оплати',
    question:
      'Опишіть, будь ласка, крок за кроком, як виглядає типове замовлення чи продаж: звідки приходить клієнт, що ви робите по черзі, хто виставляє рахунок і як клієнт платить?',
    required: true,
  },
  {
    key: 'customers',
    label: 'Клієнти',
    hint: 'хто ваші клієнти: компанії, приватні особи, клієнти з-за кордону; скільки їх на місяць',
    question:
      'Хто ваші клієнти: компанії, приватні особи, а може, клієнти з-за кордону? Приблизно скільки їх на місяць?',
    required: false,
  },
  {
    key: 'people',
    label: 'Люди',
    hint: 'чи маєте працівників, виконавців за ЦПХ або субпідрядників',
    question: 'Ви працюєте самі чи маєте працівників, виконавців за договорами або субпідрядників? Скільки їх?',
    required: false,
  },
  {
    key: 'assets',
    label: 'Обладнання та приміщення',
    hint: 'чи маєте склад, автомобілі, обладнання, приміщення, інтернет-магазин (наприклад, Prom чи Rozetka)',
    question: 'Чи є у фірми склад, автомобілі, обладнання, приміщення або інтернет-магазин?',
    required: false,
  },
  {
    key: 'problems',
    label: 'Проблеми',
    hint: 'з чим ви зараз стикаєтеся: що забирає найбільше часу, про що забуваєте, що робите вручну в Excel або на папері',
    question:
      'З чим у фірмі найважче? Що забирає найбільше часу, про що легко забути, що зараз робите вручну в Excel чи на папері?',
    required: true,
  },
  {
    key: 'wishes',
    label: 'Очікування',
    hint: 'чого очікуєте від програми, чого бракувало в інших програмах',
    question: 'Чого ви очікуєте від програми? Чи є щось, чого бракувало в програмах, якими ви користувалися раніше?',
    required: false,
  },
]

export type Coverage = Record<TopicKey, boolean>

export function emptyCoverage(): Coverage {
  return { activities: false, customers: false, people: false, assets: false, problems: false, wishes: false }
}

export function isTopicKey(v: unknown): v is TopicKey {
  return typeof v === 'string' && TOPICS.some(t => t.key === v)
}

const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ł/g, 'l')

/** Słowa świadczące, że temat padł w rozmowie (zapas, gdy AI nie oceni). */
const TOPIC_WORDS: Record<TopicKey, RegExp> = {
  // Без \b (не працює з кирилицею); „й” і „ї” після norm() стають „и” та „і”
  activities:
    /(спочатку|потім|далі|крок|замовлен|виконуєм|робимо|роблю|монтуєм|ремонтуєм|продаю|продаєм|відправля|доставля|виставля|реалізу)/,
  customers: /(клієнт|замовник|покупц|контрагент|приватн[іи] особ|компані[іїя]|з-за кордону|закордон)/,
  people: /(працівник|найман|співробітник|субпідряд|бригад|сам(?![а-яіїєґ])|сама(?![а-яіїєґ])|цпх|фоп без працівн)/,
  assets: /(склад|автомобіл|машин|авто(?![а-яіїєґ])|обладнан|приміщен|майстерн|магазин|сайт|prom|rozetka)/,
  problems:
    /(проблем|складн|важк|забува|бракує|не вистача|дратує|забирає|втрача|вручну|excel|ексел|папер|хаос|не встига|запізню|не плат)/,
  wishes: /(хотів|хотіла|хочу|потрібн|очікую|знадоб|важливо щоб|щоб програма|від програми)/,
}

/** Tematy wykryte w tekście klienta słowami (wymagane tematy dodatkowo wymagają kilku zdań). */
export function ruleCoverage(userText: string): Coverage {
  const t = norm(userText)
  const out = emptyCoverage()
  for (const topic of TOPICS) out[topic.key] = TOPIC_WORDS[topic.key].test(t)
  return out
}

/** Pokrycie tematów: temat liczy się, gdy wskazało go AI albo reguły (nic nie znika między krokami). */
export function mergeCoverage(...parts: (Partial<Record<string, unknown>> | null | undefined)[]): Coverage {
  const out = emptyCoverage()
  for (const p of parts) {
    if (!p) continue
    for (const topic of TOPICS) if (p[topic.key] === true) out[topic.key] = true
  }
  return out
}

export function missingTopics(coverage: Coverage, onlyRequired = false): Topic[] {
  return TOPICS.filter(t => !coverage[t.key] && (!onlyRequired || t.required))
}

/** Czy klient może pominąć dalsze pytania. */
export function canSkip(coverage: Coverage, asked: number): boolean {
  return missingTopics(coverage, true).length === 0 || asked >= SKIP_AFTER_QUESTIONS
}

/** Temat następnego pytania: najpierw wymagane, potem pozostałe. */
export function nextTopic(coverage: Coverage): Topic | null {
  return missingTopics(coverage, true)[0] ?? missingTopics(coverage)[0] ?? null
}

/**
 * Czy MiSKa musi dopytać mimo odpowiedzi AI „wystarczy”: wymagany temat nie padł,
 * limit pytań nie minął i klient nie kliknął „Pomiń pytania”.
 */
export function mustAskMore(coverage: Coverage, asked: number, force: boolean): boolean {
  if (force || asked >= MAX_QUESTIONS) return false
  return missingTopics(coverage, true).length > 0
}

/** Długość pierwszego opisu w znakach (bez wielokrotnych spacji). */
export function descriptionLength(text: string): number {
  return text.replace(/\s+/g, ' ').trim().length
}

/**
 * Moduły branżowe „wkrótce” (jeszcze ich nie ma w programie). Onboarding proponuje je klientom,
 * których branża lub opis pasuje, a klient zaznacza „Chcę ten moduł”. Superadmin widzi ranking
 * zainteresowania w /nimda/onboarding → „Potrzeby klientów” i na tej podstawie planuje nowe moduły.
 *
 * Gdy moduł powstanie: dopisz go do lib/modules i ONBOARDING_MODULES, a stąd usuń.
 */

export interface UpcomingModule {
  key: string
  label: string
  hint: string
  /** Початки кодів КВЕД (напр. '45.20', '96'), для яких пропонуємо модуль. */
  codes: string[]
  /** Słowa w opisie klienta (bez polskich znaków, małe litery). */
  words: RegExp
}

export const UPCOMING_MODULES: UpcomingModule[] = [
  {
    key: 'tire_storage',
    label: 'Сезонне зберігання шин',
    hint: 'Зберігання шин і коліс клієнтів: місце на складі, етикетки, нагадування про сезонну заміну, оплата за зберігання.',
    codes: ['45.20', '45.31', '45.32'],
    words: /(шин|шиномонтаж|вулканіз|детейлінг|перевзуван|зимов[іи]х колі|літн[іи]х колі|диск)/,
  },
  {
    key: 'service_orders',
    label: 'Сервісні замовлення (заказ-наряд)',
    hint: 'Прийом авто чи техніки в ремонт, заказ-наряд, запчастини та роботи, статус для клієнта, рахунок із замовлення.',
    codes: ['45.20', '33', '95'],
    words: /(сто(?![а-яіїєґ])|автосервіс|майстерн|механік|сервіс|ремонт техн|ремонт авто|несправн|діагност|детейлінг)/,
  },
  {
    key: 'bookings',
    label: 'Онлайн-запис і графік візитів',
    hint: 'Календар візитів клієнтів, SMS-нагадування, графік працівників, рахунок або чек після візиту.',
    codes: ['96.02', '96.04', '86', '93', '45.20', '75'],
    words: /(запис|бронюван|візит|графік|перукар|барбер|косметол|салон|детейлінг)/,
  },
  {
    key: 'passes',
    label: 'Абонементи та пакети послуг',
    hint: 'Продаж абонементів і пакетів, лічильник використаних візитів або процедур, нагадування про кінець терміну.',
    codes: ['93.13', '96.04', '85.51', '85.52'],
    words: /(абонемент|пакет послуг|заняття|спортзал|фітнес|курс)/,
  },
  {
    key: 'recipes',
    label: 'Техкарти та собівартість страв',
    hint: 'Техкарти з цінами інгредієнтів, собівартість порції (food cost), списання продуктів зі складу при продажу.',
    codes: ['56', '10.71', '10.89'],
    words: /(рецепт|техкарт|food cost|інгредієнт|порці|страв|пекарн|кондитер)/,
  },
  {
    key: 'rentals',
    label: 'Оренда приміщень і комунальні платежі',
    hint: 'Список приміщень і орендарів, щомісячна оренда, перевиставлення комунальних послуг, депозити та нагадування про борги.',
    codes: ['68.20', '68.32'],
    words: /(оренд|орендар|здаю приміщ|комунальн)/,
  },
  {
    key: 'equipment_rental',
    label: 'Прокат обладнання та техніки',
    hint: 'Обладнання та техніка в прокат, договори й акти передачі, застава, розрахунок за дні оренди.',
    codes: ['77'],
    words: /(прокат|оренда техніки|оренда обладнан|риштуван)/,
  },
  {
    key: 'job_time',
    label: 'Робочий час на замовленнях',
    hint: 'Години працівників на конкретних замовленнях чи об’єктах, погодинний рахунок клієнту, вартість праці.',
    codes: ['41', '42', '43', '62', '71'],
    words: /(годин|робочий час|облік часу|погодинн)/,
  },
  {
    key: 'fuel_cards',
    label: 'Паливні картки',
    hint: 'Імпорт транзакцій паливних карток, прив’язка заправок до авто й водіїв, витрати пального на кілометр.',
    codes: ['49.41', '49.39', '53'],
    words: /(паливн[аіу] картк|заправк|пальн|дизел|бензин)/,
  },
  {
    key: 'complaints',
    label: 'Гарантія та рекламації',
    hint: 'Облік рекламацій і гарантійних ремонтів, строки відповіді, обмін або повернення, коригування рахунку.',
    codes: ['47', '45.32', '95'],
    words: /(рекламац|гаранті|повернення товар|скарг)/,
  },
]

const byKey = new Map(UPCOMING_MODULES.map(m => [m.key, m]))

export function isUpcomingKey(v: unknown): v is string {
  return typeof v === 'string' && byKey.has(v)
}

export function upcomingModule(key: string): UpcomingModule | null {
  return byKey.get(key) ?? null
}

export function upcomingLabel(key: string): string {
  return byKey.get(key)?.label ?? key
}

export interface UpcomingProposal {
  key: string
  reason: string
}

const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ł/g, 'l')

const codeDigits = (c: string) => c.replace(/\D/g, '')

/** Czy kod PKD (np. '45.20.Z', '4520Z') zaczyna się od prefiksu z katalogu (np. '45.20', '45'). */
export function codeMatches(code: string, prefix: string): boolean {
  const c = codeDigits(code)
  const p = codeDigits(prefix)
  return !!c && !!p && c.startsWith(p)
}

/**
 * Moduły „wkrótce” pasujące do firmy: z opisu (mocniejszy sygnał) i z kodów PKD.
 * `ai` to klucze wskazane przez AI z powodem (mają pierwszeństwo).
 */
export function proposeUpcoming(description: string, codes: string[], ai: Record<string, string> = {}): UpcomingProposal[] {
  const text = norm(description)
  const out: UpcomingProposal[] = []
  for (const m of UPCOMING_MODULES) {
    if (ai[m.key]) out.push({ key: m.key, reason: ai[m.key] })
    else if (m.words.test(text)) out.push({ key: m.key, reason: 'Випливає з вашого опису діяльності.' })
    else if (codes.some(c => m.codes.some(p => codeMatches(c, p)))) out.push({ key: m.key, reason: 'Відповідає коду КВЕД вашої фірми.' })
  }
  return out
}

/**
 * Polityka prywatności (RODO), regulamin i umowa powierzenia mają wspólną wersję. Zmiana treści = nowa wersja,
 * wtedy każdy użytkownik po zalogowaniu akceptuje ją ponownie.
 *
 * ZASADA (CLAUDE.md): nowy dostawca, nowa integracja albo nowy moduł, który przetwarza dane osobowe w nowy sposób
 * → w tym samym PR wpis w PRIVACY_PROCESSORS (rejestr podmiotów przetwarzających) i w treści
 * app/polityka-prywatnosci/page.tsx, a potem nowa data w PRIVACY_POLICY_VERSION.
 * Wersja UA: teksty po ukraińsku (GDPR – operator w UE – oraz Закон України «Про захист персональних даних»).
 */
export const PRIVACY_POLICY_VERSION = '2026-12-14'

/** Domyślny adres w sprawach danych osobowych (gdy w Vercelu nie ustawiono PRIVACY_CONTACT_EMAIL). */
export const PRIVACY_DEFAULT_EMAIL = 'kontakt@mojasuperksiegowa.pl'

/** Dane administratora z ustawień Vercel (bez nich strona pokazuje ogólny opis operatora). */
export function privacyController() {
  return {
    name: process.env.PRIVACY_CONTROLLER_NAME?.trim() || 'оператор сервісу MiSK – Moja Super Księgowa (MiSKA)',
    address: process.env.PRIVACY_CONTROLLER_ADDRESS?.trim() || null,
    email: process.env.PRIVACY_CONTACT_EMAIL?.trim() || PRIVACY_DEFAULT_EMAIL,
  }
}

export type PrivacyProcessor = {
  /** Назва постачальника. */
  name: string
  /** Для чого і які дані. */
  purpose: string
  /** Де обробляються дані і на якій підставі поза ЄЕЗ. */
  where: string
}

/**
 * Реєстр розпорядників (суброзпорядників) персональних даних. Показується в політиці конфіденційності та в
 * договорі доручення. Державні реєстри (ЄДР, ДПС, польські реєстри) тут не вказані – це органи, з якими ми
 * обмінюємося даними на доручення компанії або за законом (опис у політиці, розділ 5).
 */
export const PRIVACY_PROCESSORS: PrivacyProcessor[] = [
  {
    name: 'Supabase Inc.',
    purpose: 'база даних застосунку та частина файлів (зашифрована, доступ лише з сервера застосунку)',
    where: 'сервери у Франкфурті (ЄС)',
  },
  {
    name: 'Vercel Inc.',
    purpose:
      'сервери застосунку, приватне сховище файлів (Vercel Blob), шлюз AI Gateway і статистика відвідувань без cookies',
    where: 'сервери застосунку у Франкфурті (ЄС); компанія зі США – стандартні договірні умови та EU-US Data Privacy Framework',
  },
  {
    name: 'Anthropic PBC (моделі Claude)',
    purpose: 'розпізнавання документів, асистентка MiSKA, аналіз файлів – через шлюз Vercel AI Gateway',
    where: 'США або ЄС (залежно від постачальника, обраного шлюзом) – стандартні договірні умови',
  },
  {
    name: 'OpenAI (OpenAI Ireland Ltd / OpenAI LLC)',
    purpose:
      'резервне розпізнавання документів у Центрі AI (через AI Gateway) та перетворення відповідей MiSKI на мовлення (голос MiSKI)',
    where: 'США – стандартні договірні умови',
  },
  {
    name: 'Google (Google Cloud / Gemini, Google Календар)',
    purpose: 'розшифровка голосових повідомлень (через AI Gateway) та Google Календар, якщо користувач його підключить',
    where: 'ЄС або США – стандартні договірні умови та EU-US Data Privacy Framework',
  },
  {
    name: 'Meta Platforms Ireland (WhatsApp Business)',
    purpose: 'повідомлення WhatsApp з MiSKOЮ та клієнтам компанії, якщо компанія увімкне цю функцію',
    where: 'ЄС і США – стандартні договірні умови та EU-US Data Privacy Framework',
  },
  {
    name: 'SMSAPI (LINK Mobility Poland)',
    purpose: 'надсилання SMS (коди, нагадування, повідомлення компанії її клієнтам)',
    where: 'Польща (ЄС)',
  },
  {
    name: 'Twilio Inc.',
    purpose: 'номери телефонів MiSK і надсилання SMS/WhatsApp з цих номерів, якщо компанія обере номер від MiSK',
    where: 'США – стандартні договірні умови та EU-US Data Privacy Framework',
  },
  {
    name: 'Resend (Plus Five Five Inc.)',
    purpose: 'надсилання e-mail із застосунку (коди входу, сповіщення, рахунки контрагентам)',
    where: 'США – стандартні договірні умови',
  },
  {
    name: 'Microsoft (Microsoft 365 / Graph)',
    purpose: 'доступ до корпоративної скриньки Microsoft 365, якщо користувач підключить її в Пошті (вміст не зберігаємо)',
    where: 'згідно з договором користувача з Microsoft (зазвичай ЄС)',
  },
  {
    name: 'Prom.ua, Rozetka, PayPal',
    purpose: 'лише якщо компанія сама підключить обліковий запис: завантаження замовлень і платежів',
    where: 'Україна; PayPal (Europe) S.à r.l. – Люксембург',
  },
  {
    name: 'Komoot (Photon)',
    purpose: 'підказки адрес під час введення (надсилається лише введений фрагмент адреси)',
    where: 'Німеччина (ЄС)',
  },
]

/**
 * Skuteczność odpowiedzi MiSKi – teksty i słowa kluczowe kraju (PL).
 * Jedyny plik różny w PL/SK/UA; logika w answer-quality-core.ts jest identyczna we wszystkich repo.
 */
import { APP_LOCALE } from '@/lib/country'
import type { AnswerCategory, AnswerSource, ErrorReason, VerificationStatus } from './answer-quality-core'

export const AQ_LOCALE = 'uk-UA'

export const STATUS_LABELS: Record<VerificationStatus, string> = {
  correct: 'Правильна',
  partial: 'Частково правильна',
  incorrect: 'Неправильна',
  forwarded: 'Передана бухгалтеру',
  pending: 'Очікує перевірки',
}

export const REASON_LABELS: Record<ErrorReason, string> = {
  no_data: 'MiSKA не мала даних у застосунку',
  outdated_data: 'Неактуальні дані',
  wrong_law: 'Помилкові норми закону або тлумачення',
  wrong_calculation: 'Помилковий розрахунок або суми',
  wrong_company_or_period: 'Переплутано фірму або період',
  misunderstood: 'Неправильно зрозуміле питання',
  incomplete: 'Неповна відповідь',
  wrong_app_instruction: 'Помилкова інструкція з користування програмою',
  other: 'Інша причина',
}

export const CATEGORY_LABELS: Record<AnswerCategory, string> = {
  taxes: 'Податки і внески',
  invoices: 'Рахунки і продажі',
  costs: 'Витрати і закупівлі',
  documents: 'Документи',
  bank: 'Банк і платежі',
  hr: 'Кадри і зарплата',
  app: 'Користування програмою',
  command: 'Команди',
  other: 'Інше',
}

export const SOURCE_LABELS: Record<AnswerSource, string> = {
  code: 'З даних застосунку (без ШІ)',
  model: 'Модель ШІ',
}

/** Słowa (bez polskich znaków, małe litery) – pierwsze dopasowanie wygrywa, w kolejności kategorii poniżej. */
export const CATEGORY_KEYWORDS: Partial<Record<AnswerCategory, string[]>> = {
  taxes: ['пдв', 'податк', 'податок', 'єсв', 'єдин', 'внес', 'пдфо', 'військов', 'декларац', 'податков', 'звіт'],
  invoices: ['рахунок', 'рахунк', 'рахунок-фактур', 'продаж', 'виставит', 'покупц', 'накладн', 'чек'],
  costs: ['витрат', 'закупів', 'купив', 'пальн', 'заправ', 'постачальн'],
  hr: ['працівник', 'співробітн', 'договір', 'договор', 'зарплат', 'відпуст', 'кадр', 'охорон праці', 'медогляд'],
  bank: ['банк', 'переказ', 'виписк', 'платіж', 'оплат', 'сплат', 'каса', 'готівк', 'позик'],
  documents: ['документ', 'скан', 'фото', 'вкладен', 'файл', 'pdf', 'завантаж', 'надісл'],
  app: [
    'як ',
    'де ',
    'кнопк',
    'меню',
    'екран',
    'увійти',
    'пароль',
    'налаштуван',
    'застосун',
    'програм',
    'не працює',
    'помилк',
  ],
}

/** Komunikaty walidacji weryfikacji i wiedzy (serwer). */
export const AQ_ERRORS = {
  status: 'Оберіть оцінку відповіді',
  reason: 'Вкажіть причину помилки',
  corrected: 'Напишіть виправлену відповідь',
  tooLong: 'Текст може мати не більше 4000 символів',
  proposeNeedsAnswer: 'До бази знань можна запропонувати лише правильну або виправлену відповідь',
  notFound: 'Відповідь не знайдено',
  forwarded: 'Це питання передано бухгалтеру – дайте відповідь у «Питаннях до бухгалтера»',
  noAnswer: 'MiSKA тут не відповіла (технічна помилка) – немає чого оцінювати',
  sendNeedsCorrection: 'Клієнту можна надіслати лише виправлену відповідь',
  anonymizeForAll: 'Перш ніж опублікувати для всіх фірм, видаліть дані фірми й осіб і позначте «Дані знеособлено»',
  personalDataFound: 'Текст досі містить дані, за якими можна впізнати фірму або особу',
  db: 'Помилка бази даних',
  noMigration: 'У базі немає колонок перевірки (міграція 202)',
  notProposal: 'Це не пропозиція',
  publishFailed: 'Не вдалося опублікувати',
  useProposalPublish: 'Пропозицію опублікуйте кнопкою «Опублікувати в знаннях MiSKA»',
}

/** Nazwy wykrytych danych (podpowiedź przy anonimizacji). */
export const PERSONAL_DATA_LABELS: Record<string, string> = {
  email: 'адреса e-mail',
  phone: 'номер телефону',
  iban: 'номер рахунку (IBAN)',
  id_number: 'код ЄДРПОУ/РНОКПП або інший ідентифікатор',
  doc_number: 'номер документа',
  name: 'назва фірми або ім’я та прізвище',
  amount: 'kwota w pytaniu (konkretna sprawa firmy)',
}

/** Teksty ekranów: Centrum AI → Weryfikacja odpowiedzi MiSKi i panel superadmina „Skuteczność MiSKi”. */
export const AQ_UI = {
  // Centrum AI
  reviewTitle: 'Перевірка відповідей MiSKA',
  reviewIntro:
    'Відповіді MiSKA клієнтам ваших фірм. Оцініть кожну: «Правильна», «Частково правильна» або «Неправильна» – при помилці вкажіть причину й напишіть виправлену відповідь. Поки відповідь ніхто не перевірив, вона не вважається правильною.',
  reviewButton: 'Перевірка відповідей',
  back: 'Назад до Центру ШІ',
  refresh: 'Оновити',
  all: 'Усі',
  allCategories: 'Усі категорії',
  allSources: 'Будь-яке джерело',
  period: 'Період',
  periods: { '7': '7 днів', '30': '30 днів', '90': '90 днів', '365': '12 місяців' } as Record<string, string>,
  client: 'Клієнт питає',
  miska: 'MiSKA відповіла',
  correctedLabel: 'Виправлена відповідь',
  correctedPlaceholder: 'Напишіть, якою має бути правильна відповідь',
  reasonLabel: 'Причина помилки',
  reasonPlaceholder: 'Оберіть причину',
  noteLabel: 'Примітка (необов’язково)',
  approve: 'Правильна',
  partial: 'Частково правильна',
  incorrect: 'Неправильна',
  save: 'Зберегти оцінку',
  cancel: 'Скасувати',
  sendToClient: 'Надіслати виправлену відповідь клієнту (дзвіночок у застосунку, WhatsApp, якщо питав у WhatsApp)',
  proposeKnowledge: 'Запропонувати до бази знань MiSKA (адміністрація перевірить і знеособить перед використанням)',
  saved: 'Оцінку збережено',
  savedSent: 'Оцінку збережено, виправлену відповідь надіслано клієнту',
  verifiedBy: 'Перевірено',
  changeReview: 'Змінити оцінку',
  empty: 'У цьому поданні немає відповідей.',
  forwardedInfo: 'Питання передано бухгалтеру – відповідь у «Питаннях до бухгалтера».',
  knowledgeProposed: 'Запропоновано до бази знань',
  knowledgePublished: 'У базі знань MiSKA',
  knowledgeRejected: 'Пропозицію до знань відхилено',
  summary: 'Ефективність за обраний період',
  whatsapp: 'WhatsApp',
  app: 'Застосунок',
  // Panel superadmina
  superadminPanel: 'Панель суперадміністратора',
  statsTitle: 'Ефективність MiSKA',
  statsTile: 'Правильні відповіді, виправлення бухгалтерів, передачі',
  statsIntro:
    'Як часто MiSKA відповідає правильно і як часто потребує бухгалтера. Відсоток правильних рахуємо лише з перевірених відповідей – неперевірені не зараховуються як правильні.',
  company: 'Фірма',
  allCompanies: 'Усі фірми',
  category: 'Категорія',
  source: 'Джерело відповіді',
  total: 'Усі відповіді ШІ',
  verified: 'Перевірені',
  pctCorrect: 'Правильні (з перевірених)',
  pctNeedsCorrection: 'Потребували виправлення',
  pctForwarded: 'Передані бухгалтерам',
  pending: 'Очікують перевірки',
  topErrors: 'Найчастіші помилки',
  byCategory: 'Ефективність за категоріями питань',
  bySource: 'Ефективність за джерелом відповіді',
  timeline: 'Зміна ефективності в часі',
  history: 'Історія виправлень',
  colCategory: 'Категорія',
  colSource: 'Джерело',
  colTotal: 'Відповіді',
  colVerified: 'Перевірені',
  colCorrect: 'Правильні',
  colPartial: 'Частково',
  colIncorrect: 'Неправильні',
  colForwarded: 'Передані',
  colPeriod: 'Період',
  colWhen: 'Коли',
  colWho: 'Хто',
  colQuestion: 'Питання',
  colOriginal: 'Відповідь MiSKA',
  colCorrected: 'Виправлення',
  colReason: 'Причина',
  noData: 'За обраний період немає даних.',
  noVerified: 'немає перевірених',
  knowledgeProposals: 'Пропозиції до бази знань, що очікують перевірки',
  knowledgeLink: 'Перевірити в базі знань',
  knowledgeNote:
    'Затверджені виправлення потрапляють до бази знань MiSKA лише після перевірки та знеособлення адміністрацією. Це оновлення бази знань, з якої MiSKA читає під час відповіді, – мовна модель не навчається.',
  reviewInCenter: 'Перевіряти в Центрі ШІ',
  // Baza wiedzy – propozycje
  proposalsTitle: 'Пропозиції з виправлень бухгалтерів',
  proposalsIntro:
    'Виправлені відповіді, запропоновані бухгалтерами. MiSKA їх не використовує, доки ви їх не опублікуєте. Перед публікацією для всіх фірм видаліть назви, номери та суми конкретного клієнта.',
  scopeCompany: 'Лише для цієї фірми',
  scopeAll: 'Для всіх фірм',
  anonymized: 'Дані знеособлено (без назв, номерів і даних осіб)',
  publish: 'Опублікувати в знаннях MiSKA',
  reject: 'Відхилити',
  personalHint: 'Виявлено',
}

/** Panel skuteczności: sekcja uczenia z decyzji (kategorie kosztów). */
export const LEARNING_UI = {
  title: 'Навчання MiSKA на рішеннях – категорії витрат',
  intro:
    'MiSKA пропонує категорію вхідного рахунку (AI або правило постачальника: 2 останні рішення фірми для цього постачальника були однакові). Кожне виправлення людини навчає її далі. Точність = пропозиції, які ніхто не виправив.',
  accuracy: 'Точність пропозицій',
  proposed: 'Пропозиції MiSKA',
  byRule: 'з правил постачальників',
  confirmed: 'Підтверджено вручну',
  corrected: 'Виправлено людиною',
  manual: 'Ручні рішення (матеріал для навчання)',
}

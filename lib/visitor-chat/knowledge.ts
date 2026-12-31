import { COMPANY } from '@/lib/company/info'

/**
 * Wiedza czatu MiSKa dla odwiedzających (niezalogowanych gości na stronie).
 *
 * To JEDYNE źródło, z którego czat odpowiada: treść strony, opis funkcji, pakiety i cennik.
 * Czat nie ma dostępu do bazy klientów, faktur ani żadnych danych firm.
 * Każda sekcja ma identyfikator, który model podaje jako źródło odpowiedzi,
 * a okienko pokazuje gościowi tytuł i link do strony, z której pochodzi informacja.
 *
 * Aktualizuj razem ze stroną logowania, stroną główną (/welcome), stroną /o-nas (lib/company/info.ts) i cennikiem (lib/personal/plans.ts).
 */
export interface KnowledgeSection {
  id: string
  title: string
  /** strona, na której gość znajdzie tę informację (link w źródłach) */
  url: string | null
  text: string
}

/**
 * MiSK Україна: wiedza czatu dla gości po ukraińsku (wersja ua.misk.work).
 * Bez treści tylko-PL (KSeF, ZUS, JPK, PIT, konto prywatne). Aktualizuj razem z components/public-site/landing-ua.tsx.
 */
export const VISITOR_KNOWLEDGE: KnowledgeSection[] = [
  {
    id: 'o-programie',
    title: 'Що таке MiSK',
    url: '/welcome',
    text: `MiSK (Моя Інтерактивна Супер Бухгалтерка, сайт ua.misk.work) – бухгалтерська програма онлайн з AI-асистенткою MiSKA, яка поєднує бухгалтерське бюро та його клієнтів (ФОП і малі ТОВ) в одній програмі.
Гасло: «Менше ганятися за клієнтами». Клієнт сам додає документи, бачить, чого бракує в місяці, і отримує нагадування, а бухгалтер бачить усе в одній панелі.
AI розпізнає документи (рахунки, чеки, договори) і підказує, а бухгалтер затверджує. AI нічого не проводить самостійно.
Програма працює в браузері на комп’ютері й телефоні. Українська версія розвивається: деякі розділи (податкові накладні та реєстрація в ЄРПН, декларації) ще готуються.`,
  },
  {
    id: 'dla-biur',
    title: 'Для бухгалтерських бюро',
    url: '/welcome#dla-kogo',
    text: `Панель бюро: усі клієнти в одному місці, статуси місяця, терміни, повідомлення від клієнтів, нові документи, закриття місяця.
Облік часу роботи бюро біля кожного клієнта (рахується автоматично) і рентабельність клієнтів: години, щомісячна оплата, ефективна ставка, маржа.
Бюро вирішує, які модулі ввімкнути кожному клієнту.`,
  },
  {
    id: 'fop',
    title: 'Податки ФОП',
    url: '/welcome#funkcje',
    text: `Для ФОП груп 1–3: єдиний податок, військовий збір, мінімальний ЄСВ, податковий календар із сумами та термінами, контроль річного ліміту доходу групи (попередження, коли дохід наближається до межі).
Перевірка кодів ЄДРПОУ та РНОКПП, ставки ПДВ 20%, 14%, 7% і 0%.
Податкові накладні (XML, підпис КЕП, реєстрація в ЄРПН) і декларації ще готуються.`,
  },
  {
    id: 'dokumenty',
    title: 'Документи, фото і банк',
    url: '/welcome#funkcje',
    text: `Клієнт додає фото чеків, рахунків і договорів з телефону або комп’ютера, AI розпізнає дані. Список документів, яких бракує в місяці, протоколи передачі документів між клієнтом і бюро.
Банківські виписки: імпорт і зіставлення платежів із рахунками. Імпорт виписок monobank і ПриватБанк готується.`,
  },
  {
    id: 'sprzedaz',
    title: 'Рахунки, пропозиції, склад, проєкти',
    url: '/welcome#funkcje',
    text: `Рахунки та акти, комерційні пропозиції (також з листа клієнта за допомогою AI), прайс-лист, склад, проєкти з доходами й витратами та їх рентабельністю. Рахунки та документи для податкової завжди українською, валюта – гривня (₴).`,
  },
  {
    id: 'miska-jezyki',
    title: 'Асистентка MiSKA і мови',
    url: '/welcome',
    text: `MiSKA в програмі відповідає на запитання про дані своєї компанії (продажі, витрати, податки, терміни) і про роботу з програмою. Бачить лише дані компанії, до якої користувач має доступ.
Повідомлення між клієнтом і бюро з файлами.
Мови інтерфейсу: українська (за замовчуванням), російська та англійська – перемикач на сторінці входу та у верхній панелі.`,
  },
  {
    id: 'ceny',
    title: 'Ціни',
    url: '/welcome#dla-kogo',
    text: `Ціну програми встановлюємо індивідуально для кожного бюро та компанії: залежить від кількості клієнтів, документів і потрібних модулів. Публічного прайсу немає.
Щоб дізнатися ціну, напишіть на ${COMPANY.email} або залиште контакт у цьому чаті (кнопка «Залишити контакт»), і ми зв’яжемося з пропозицією.`,
  },
  {
    id: 'jak-zaczac',
    title: 'Як почати',
    url: '/register',
    text: `Реєстрація компанії: сторінка /register (кнопка «Зареєструвати компанію» на головній сторінці та на сторінці входу).
Якщо бухгалтер надіслав вам посилання-запрошення, зареєструйтеся за цим посиланням: бухгалтер одразу стане вашим бухгалтером у програмі.
Вхід: сторінка /login, e-mail і пароль.`,
  },
  {
    id: 'bezpieczenstwo',
    title: 'Безпека і конфіденційність',
    url: '/polityka-prywatnosci',
    text: `Дані зберігаються в зашифрованій базі в Європейському Союзі (Франкфурт), з’єднання зашифроване, доступ лише із сервера програми.
AI: користуємося лише платними AI-сервісами, які не навчають моделі на даних клієнтів і одразу видаляють вміст після відповіді.`,
  },
  {
    id: 'o-firmie',
    title: `Про нас: ${COMPANY.name}`,
    url: null,
    text: `Програму MiSK створює та розвиває ${COMPANY.name} – польська IT-компанія, яка реалізує проєкти по всій Європі (вебзастосунки, AI-рішення, CRM). Українська версія MiSK працює на ua.misk.work.`,
  },
  {
    id: 'kontakt',
    title: 'Контакти',
    url: null,
    text: `Найшвидше: напишіть на ${COMPANY.email} або залиште телефон чи e-mail у цьому чаті (кнопка «Залишити контакт»), і ми відповімо.`,
  },
]

/** Wiedza z sekcjami dobranymi do rozmowy; sekcja o tym samym id zastępuje stałą (np. cennik z ustawień). */
export const withSections = (extra: KnowledgeSection[]): KnowledgeSection[] => [
  ...VISITOR_KNOWLEDGE.map(s => extra.find(e => e.id === s.id) ?? s),
  ...extra.filter(e => !VISITOR_KNOWLEDGE.some(s => s.id === e.id)),
]

export const KNOWLEDGE_BY_ID: Record<string, KnowledgeSection> = Object.fromEntries(
  VISITOR_KNOWLEDGE.map(s => [s.id, s]),
)

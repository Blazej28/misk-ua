/**
 * Wizyty i rezerwacje – wszystkie napisy modułu i słowa do rozpoznawania odpowiedzi klientów (PL).
 * Kod modułu jest wspólny z SK i UA; różni się tylko ten plik.
 */
import { localDay } from '@/lib/przechowalnia/core'
import { COUNTRY } from '@/lib/przechowalnia/country'
import { localTime, weekday, type AppointmentStatus, type Channel, type ResourceKind, type Slot } from './core'

const DAY_AT = ['у неділю', 'у понеділок', 'у вівторок', 'у середу', 'у четвер', 'у пʼятницю', 'у суботу']

/** „w środę 10.12 o 10:00” */
export function fmtSlot(iso: string): string {
  const d = localDay(iso)
  return `${DAY_AT[weekday(d)]} ${d.slice(8, 10)}.${d.slice(5, 7)} о ${localTime(iso)}`
}

/** „w środę 10.12 o 10:00 lub w czwartek 11.12 o 14:30” albo lista z numerami przy 3+ terminach. */
export function fmtSlotList(slots: Slot[]): string {
  if (slots.length === 1) return fmtSlot(slots[0].start)
  if (slots.length === 2) return `1) ${fmtSlot(slots[0].start)} або 2) ${fmtSlot(slots[1].start)}`
  return slots.map((s, i) => `${i + 1}) ${fmtSlot(s.start)}`).join(', ')
}

export const fmtDayLong = (date: string) =>
  new Date(`${date}T12:00:00Z`).toLocaleDateString(COUNTRY.locale, {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    timeZone: 'UTC',
  })

const svcPart = (s: string | null | undefined) => (s ? ` на послугу «${s}»` : '')

/** Słowa w odpowiedziach klientów (porównanie bez polskich znaków; krótkie ≤3 litery – całe słowo, dłuższe – początek słowa). */
export const W = {
  language: 'українська',
  dayNames: ['неділя', 'понеділок', 'вівторок', 'середа', 'четвер', 'пʼятниця', 'субота'],
  weekdays: [
    ['неділ', 'нд'],
    ['понеділ', 'пн'],
    ['вівтор', 'вт'],
    ['серед', 'ср'],
    ['четвер', 'чт'],
    ['пятниц', 'пт'],
    ['субот', 'сб'],
  ],
  ordinals: [
    ['перший', 'перша', 'перше', 'першого', 'першии'],
    ['другий', 'друга', 'друге', 'другого'],
    ['третій', 'третя', 'третє', 'третього'],
    ['четвертий', 'четверта', 'четверте'],
    ['пʼятий', 'пʼята', 'пʼяте'],
  ],
  today: ['сьогодні', 'сегодня'],
  tomorrow: ['завтра'],
  after: ['після', 'пізніше', 'від', 'з', 'после'],
  before: ['до', 'перед'],
  at: ['о', 'об', 'на', 'годині', 'близько', 'в'],
  morning: ['зранку', 'вранці', 'ранок', 'до обіду', 'утром'],
  afternoon: ['після обіду', 'вдень', 'увечері', 'ввечері', 'вечером'],
  yes: ['так', 'да', 'ок', 'окей', 'підходить', 'підтверджую', 'згоден', 'згодна', 'добре', 'супер', 'беру', 'буду'],
  no: ['ні', 'нет', 'жоден', 'жодний', 'жодна', 'нажаль', 'жаль', 'не підходить'],
  noPhrases: ['не підходить', 'не можу', 'не встигну', 'на жаль'],
  cancel: ['скасу', 'скасов', 'відмін', 'відмов', 'отмен'],
  reschedule: ['перенес', 'перенест', 'змін', 'поміня'],
  reschedulePhrases: [
    'інший час',
    'інший день',
    'інший термін',
    'інша дата',
    'іншии час',
    'іншии день',
    'іншии термін',
  ],
}

export const T = {
  module: 'Візити та бронювання',
  moduleHint:
    'Календар візитів клієнтів для автомийок, СТО, салонів, перукарень і сервісів: послуги з тривалістю, працівники, робочі місця й обладнання, пропозиції часу через SMS, WhatsApp та e-mail, автоматичне розпізнавання відповідей клієнтів, нагадування, зміна й скасування за посиланням, список очікування на звільнений час, історія візитів клієнта. Збережені візити залишаються після вимкнення.',
  selectCompany: 'Виберіть компанію.',
  needsMigration: 'Модуль потребує оновлення бази (скрипт scripts/211-wizyty-rezerwacje.sql).',
  loading: 'Завантаження…',
  save: 'Зберегти',
  saved: 'Збережено',
  cancel: 'Скасувати',
  delete: 'Видалити',
  edit: 'Змінити',
  add: 'Додати',
  close: 'Закрити',
  none: '—',
  confirmDelete: 'Точно видалити?',
  minutes: 'хв',

  tabs: {
    calendar: 'Календар',
    offers: 'Пропозиції часу',
    waitlist: 'Список очікування',
    customers: 'Клієнти та історія',
    settings: 'Послуги та налаштування',
  },

  status: { confirmed: 'Записано', done: 'Завершено', cancelled: 'Скасовано', no_show: 'Не прийшов' } as Record<
    AppointmentStatus,
    string
  >,
  offerStatus: {
    open: 'Очікує відповіді',
    accepted: 'Записано',
    declined: 'Відхилено',
    expired: 'Минув термін',
    cancelled: 'Скасовано',
  } as Record<string, string>,
  channel: { whatsapp: 'WhatsApp', sms: 'SMS', email: 'E-mail' } as Record<Channel, string>,
  resourceKind: { employee: 'Працівник', station: 'Робоче місце', device: 'Обладнання' } as Record<
    ResourceKind,
    string
  >,
  source: {
    app: 'у панелі',
    link: 'за посиланням',
    sms: 'SMS',
    whatsapp: 'WhatsApp',
    email: 'e-mail',
    waitlist: 'зі списку очікування',
  } as Record<string, string>,
  msgStatus: {
    sent: 'надіслано',
    manual: 'надіслати з телефону',
    failed: 'помилка надсилання',
    received: 'відповідь клієнта',
    duplicate: 'вже надіслано',
  } as Record<string, string>,
  days: ['Нд', 'Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб'],

  calendar: {
    title: 'Візити та бронювання',
    subtitle: 'Календар візитів компанії. Записи зі Зберігання шин видно тут, вони займають вибране робоче місце.',
    newVisit: 'Новий візит',
    propose: 'Запропонувати час',
    today: 'Сьогодні',
    empty: 'Цього дня візитів немає.',
    tire: 'Зберігання шин',
    service: 'Послуга',
    noService: 'Без послуги (вкажіть тривалість)',
    resource: 'Працівник / робоче місце',
    anyResource: 'Будь-який вільний',
    date: 'День',
    time: 'Час',
    freeTimes: 'Вільний час',
    noFree: 'Цього дня немає вільного часу.',
    duration: 'Тривалість (хв)',
    customer: 'Клієнт (імʼя та прізвище або компанія)',
    phone: 'Телефон',
    email: 'E-mail',
    channel: 'Канал повідомлень',
    notes: 'Примітки',
    notify: 'Надіслати клієнту підтвердження',
    outside: 'Зберегти й поза робочим часом',
    saveVisit: 'Зберегти візит',
    done: 'Завершено',
    noShow: 'Не прийшов',
    cancelVisit: 'Скасувати',
    move: 'Перенести',
    proposeMove: 'Запропонувати клієнту новий час',
    cancelReason: 'Причина скасування (необовʼязково)',
    notifyCancel: 'Надіслати клієнту інформацію про скасування?',
    history: 'Історія клієнта',
    sendFromPhone: 'Надіслати з телефону',
    sentOk: 'Повідомлення надіслано',
    manualHint: 'Повідомлення чекає на надсилання з телефону компанії – натисніть «Надіслати з телефону».',
    week: 'Тиждень',
    day: 'День',
  },

  offers: {
    title: 'Пропозиції часу',
    subtitle:
      'Надіслані пропозиції та відповіді клієнтів. MiSKa підтверджує лише вільний, однозначно вибраний час; якщо відповідь неясна, просить клієнта уточнити.',
    newTitle: 'Запропонувати клієнту час',
    fromDate: 'Шукати з дня',
    count: 'Скільки варіантів',
    preview: 'Показати вільний час',
    pick: 'Позначте варіанти для надсилання',
    send: 'Надіслати пропозицію',
    messagePreview: 'Текст повідомлення',
    pasteReply: 'Вставити відповідь клієнта',
    pasteHint:
      'Якщо клієнт відповів на ваш телефон (наприклад, у WhatsApp), вставте тут його відповідь – MiSKa розпізнає вибраний час і підготує відповідь.',
    interpret: 'Розпізнати відповідь',
    outcome: {
      booked: 'Візит записано',
      taken: 'Цей час уже зайняли – запропоновано інший',
      new_options: 'Запропоновано інший час',
      no_options: 'Немає вільного часу у вказаний період',
      clarify: 'Відповідь неясна – клієнта попросили уточнити',
      declined: 'Клієнт відмовився – запитали про зручний час',
      cancelled: 'Клієнт відмовився від візиту',
      closed: 'Пропозиція вже закрита',
      confirmed_visit: 'Клієнт підтвердив візит',
    } as Record<string, string>,
    reply: 'Відповідь клієнту',
    lastReply: 'Остання відповідь клієнта',
    messages: 'Повідомлення',
    cancelOffer: 'Закрити пропозицію',
    empty: 'Немає пропозицій за останні 30 днів.',
    expires: 'Дійсна до',
  },

  waitlist: {
    title: 'Список очікування',
    subtitle:
      'Клієнти, які хочуть раніший час. Коли хтось скасує або перенесе візит, MiSKa надішле їм пропозицію звільненого часу – запишеться той, хто першим підтвердить.',
    add: 'Додати до списку',
    from: 'З дня',
    to: 'До дня',
    remove: 'Видалити зі списку',
    offered: 'Пропозицію надіслано',
    empty: 'Ніхто не чекає на час.',
  },

  customers: {
    title: 'Клієнти та історія візитів',
    subtitle: 'Усі візити клієнта: заплановані, завершені, скасовані та неявки.',
    search: 'Пошук: імʼя, телефон, e-mail…',
    total: 'Візити',
    last: 'Останній',
    next: 'Наступний',
    cancelled: 'Скасовані',
    noShow: 'Неявки',
    empty: 'Візитів немає.',
  },

  settings: {
    title: 'Послуги та налаштування візитів',
    hours: 'Робочий час компанії',
    from: 'Від',
    to: 'До',
    step: 'Через скільки хвилин починаються візити',
    lead: 'Не раніше ніж через (хв) від зараз',
    horizon: 'Пропонувати час на скільки днів наперед',
    offerCount: 'Скільки варіантів пропонувати клієнту',
    offerValid: 'Дійсність пропозиції (години)',
    reminders: 'Нагадування перед візитом',
    reminder24: 'за день (24 год)',
    reminder2: 'за 2 години',
    cancelUntil: 'Клієнт може сам скасувати або перенести до (годин перед)',
    ai: 'Розпізнавати складніші відповіді клієнтів через AI (лише текст відповіді та список часу, без даних клієнта)',
    tireResource: 'Записи зі Зберігання шин займають',
    tireNone: 'не блокують календар візитів',
    services: 'Послуги',
    serviceName: 'Назва послуги',
    duration: 'Тривалість (хв)',
    buffer: 'Перерва після послуги (хв)',
    price: 'Ціна',
    whoCan: 'Хто/що виконує',
    allResources: 'будь-хто',
    resources: 'Працівники, робочі місця та обладнання',
    resourcesHint:
      'Кожен має власний календар: два візити на одному працівнику, робочому місці чи обладнанні не можуть перетинатися. Без записів компанія має один спільний календар.',
    resourceName: 'Назва',
    kind: 'Вид',
    ownHours: 'Власний графік',
    active: 'Активний',
    addService: 'Додати послугу',
    addResource: 'Додати',
    channels:
      'Повідомлення надсилаються за налаштуваннями «Комунікація з клієнтами» компанії. Без власного номера WhatsApp/SMS повідомлення чекає у списку «надіслати з телефону».',
  },

  public: {
    title: 'Ваш візит',
    offerTitle: 'Виберіть час візиту',
    notFound: 'Візит не знайдено. Посилання могло застаріти.',
    yourVisit: 'Запланований візит',
    choose: 'Вибрати',
    otherDay: 'Інший день',
    pickDay: 'Виберіть день, щоб побачити вільний час',
    noSlots: 'Цього дня немає вільного часу.',
    booked: 'Дякуємо! Ви записані',
    cancelVisit: 'Скасувати візит',
    cancelConfirm: 'Точно скасувати візит?',
    cancelled: 'Візит скасовано.',
    change: 'Змінити час',
    decline: 'Жоден варіант мені не підходить',
    declined: 'Дякуємо за інформацію. Ми звʼяжемося з пропозицією іншого часу.',
    tooLate: (h: number) =>
      `Змінити або скасувати за посиланням можна не пізніше ніж за ${h} год до візиту. Будь ласка, зателефонуйте нам.`,
    contact: 'Контакт',
    closed: 'Ця пропозиція вже неактуальна.',
    statusLabel: 'Статус',
  },

  msg: {
    subject: (company: string) => `${company}: час візиту`,
    linkLabel: 'Вибрати або змінити час',
    offer: (company: string, service: string | null, list: string) =>
      `Добрий день, це ${company}. Маємо вільний час${svcPart(service)} ${list}. Який варіант вам підходить? Достатньо відповісти номером.`,
    slotFreed: (company: string, service: string | null, list: string) =>
      `Добрий день, це ${company}. Звільнився час${svcPart(service)}: ${list}. Бажаєте записатися? Будь ласка, відповідайте «так» – вирішує черговість відповідей.`,
    newOptions: (list: string) => `Маємо вільний час: ${list}. Який вам підходить?`,
    noneThenOther: (list: string) =>
      `На жаль, у цей час немає вільних місць. Найближчий вільний час: ${list}. Чи підходить вам якийсь варіант?`,
    noneAtAll: 'На жаль, зараз немає вільного часу. Ми звʼяжемося, коли він зʼявиться.',
    taken: (slot: string, list: string) =>
      `Вибачте, час ${slot} щойно зайняли. Можемо запропонувати: ${list}. Який вам підходить?`,
    clarify: (list: string) =>
      `Дякуємо за відповідь. Уточніть, будь ласка, який час вибрати: ${list}. Достатньо відповісти номером.`,
    declined: 'Зрозуміло. Напишіть, будь ласка, який день і час вам зручні – ми перевіримо наявність.',
    offerCancelled: 'Дякуємо за інформацію. Якщо захочете записатися пізніше – будемо раді.',
    offerClosed: 'Ця пропозиція часу вже неактуальна. Звʼяжіться з нами, ми підготуємо нову.',
    confirmed: (company: string, service: string | null, slot: string) =>
      `${company}: підтверджуємо візит${svcPart(service)} ${slot}. До зустрічі! Змінити або скасувати – за посиланням нижче.`,
    reminder: (company: string, service: string | null, slot: string) =>
      `${company}: нагадуємо про візит${svcPart(service)} ${slot}. Якщо час не підходить, відповідайте або змініть його за посиланням.`,
    thanks: (slot: string) => `Дякуємо за підтвердження. До зустрічі ${slot}!`,
    cancelledOk: (slot: string) => `Візит ${slot} скасовано. Дякуємо за інформацію.`,
    tooLateCall: 'Для зміни через повідомлення вже запізно – будь ласка, зателефонуйте нам.',
    cancelledByCompany: (company: string, slot: string) =>
      `${company}: на жаль, мусимо скасувати візит ${slot}. Перепрошуємо – ми звʼяжемося з пропозицією нового часу.`,
    movedByCompany: (company: string, slot: string) =>
      `${company}: час вашого візиту змінено на ${slot}. Якщо не підходить, будь ласка, відповідайте.`,
    byClient: 'скасовано клієнтом',
    ownerBookedTitle: (who: string) => `Новий візит: ${who}`,
    ownerCancelledTitle: (who: string) => `Клієнт скасував візит: ${who}`,
    ownerMovedTitle: (who: string) => `Клієнт змінив час візиту: ${who}`,
    ownerDeclinedTitle: (who: string) => `Клієнту не підходить запропонований час: ${who}`,
    ownerUnclearTitle: (who: string) => `Неясна відповідь клієнта – перевірте: ${who}`,
  },

  err: {
    notFound: 'Не знайдено.',
    nameRequired: 'Вкажіть назву.',
    noContact: 'Вкажіть телефон або e-mail клієнта.',
    badDate: 'Неправильна дата або час.',
    slotTaken: 'Цей час уже зайнятий або поза робочим часом.',
    noSlots: 'Найближчими днями немає вільного часу. Змініть послугу, працівника або день.',
    notActive: 'Цей візит уже неактивний.',
    tooLate: 'Для зміни чи скасування за посиланням уже запізно.',
    badAction: 'Невідома операція.',
  },
}

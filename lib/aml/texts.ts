/**
 * AML – teksty i zasady kraju (wersja PL). Ten plik jest inny w każdej wersji (PL/SK/UA);
 * lib/aml/core.ts i ekrany są wspólne.
 */
import { APP_LOCALE } from '@/lib/country'
import type { AmlFlagKind, CardStatus, RiskFactorKey, RiskLevel } from './core'

export const AML_COUNTRY = {
  homeCurrency: 'UAH',
  locale: 'uk-UA',
  law: 'Закону України № 361-IX «Про запобігання та протидію легалізації (відмиванню) доходів, одержаних злочинним шляхом, фінансуванню тероризму та фінансуванню розповсюдження зброї масового знищення»',
  lawShort: 'Закон № 361-IX',
  /** próg transakcji gotówkowej: przedsiębiorca przyjmujący lub dokonujący płatności za towary w gotówce ≥ 10 000 EUR jest instytucją obowiązaną */
  threshold: { amount: 400_000, currency: 'UAH' },
  /** limit płatności gotówką między przedsiębiorcami (Prawo przedsiębiorców, art. 19) */
  paymentLimit: { amount: 50_000, currency: 'UAH' },
  linkedDays: 30,
  fiu: {
    short: 'Держфінмоніторинг',
    name: 'Державна служба фінансового моніторингу України',
    url: 'https://fiu.gov.ua/',
  },
  registry: {
    short: 'ЄДР',
    name: 'Єдиний державний реєстр (кінцеві бенефіціарні власники)',
    url: 'https://usr.minjust.gov.ua/',
  },
  sanctions: [
    { name: 'Державний реєстр санкцій', url: 'https://drs.nsdc.gov.ua/' },
    { name: 'Санкції ЄС (EU Sanctions Map)', url: 'https://www.sanctionsmap.eu/' },
  ],
  idNumberLabel: 'РНОКПП',
  reportDeadline: 'невідкладно, у строки, визначені Законом № 361-IX',
}

/** Forma prawna klienta – osoba fizyczna (JDG): beneficjentem jest sam przedsiębiorca, bez sprawdzania w CRBR. */
export const isPersonForm = (legalForm: string | null | undefined) => !legalForm || legalForm === 'jdg'

export const AML_T = {
  title: 'Фінмоніторинг (AML)',
  intro:
    'Бухгалтерська фірма, яка бере участь у фінансових операціях клієнтів, є суб’єктом первинного фінансового моніторингу. Тут ви ведете картки клієнтів (ідентифікація, кінцеві бенефіціари, PEP і санкції, оцінка ризику), перевіряєте готівкові операції, знайдені в даних MiSK, ведете реєстр повідомлень до Держфінмоніторингу, правила та навчання бюро.',
  officeHint: 'картки клієнтів спільні для бухгалтерів клієнта, повідомлення бачить лише бюро',
  tabs: {
    clients: 'Клієнти',
    tx: 'Операції на перевірку',
    reports: 'Реєстр повідомлень',
    office: 'Правила та навчання',
  },
  tiles: { missing: 'Без картки AML', incomplete: 'Неповні картки', due: 'На оновлення', high: 'Високий ризик' },
  search: 'Пошук клієнта або коду',
  noClients: 'У панелі бюро немає клієнтів.',
  col: {
    client: 'Клієнт',
    status: 'Картка AML',
    risk: 'Ризик',
    identified: 'Ідентифікація',
    review: 'Наступний перегляд',
    checks: 'Реєстр / PEP / санкції',
  },
  openCard: 'Картка AML',
  status: {
    missing: 'немає картки',
    incomplete: 'неповна',
    ok: 'актуальна',
    due_soon: 'на оновлення',
    overdue: 'перегляд прострочено',
    ended: 'співпрацю завершено',
  } satisfies Record<CardStatus, string>,
  risk: { low: 'низький', standard: 'середній', high: 'високий' } satisfies Record<RiskLevel, string>,
  missing: {
    identified: 'ідентифікація клієнта',
    registry: 'кінцеві бенефіціари та перевірка в ЄДР',
    pep: 'перевірка PEP',
    sanctions: 'перевірка санкційних списків',
    risk: 'оцінка ризику',
  } as Record<string, string>,
  // Karta klienta
  card: {
    title: 'Картка AML клієнта',
    saved: 'Картку AML збережено',
    clientType: 'Клієнт – це',
    clientTypes: { company: 'юридична особа (ТОВ, ПП, громадська організація)', person: 'фізична особа / ФОП' },
    sectionId: '1. Ідентифікація та верифікація',
    identifiedAt: 'Дата ідентифікації',
    method: 'Спосіб верифікації',
    methods: {
      in_person: 'особисто, з документом',
      remote_esign: 'дистанційно, КЕП / Дія',
      remote_other: 'дистанційно, інакше (вищий ризик)',
    },
    purpose: 'Мета та характер ділових відносин',
    purposePh: 'напр. бухгалтерський облік і зарплата для інтернет-магазину',
    start: 'Початок співпраці',
    end: 'Співпрацю завершено',
    endHint: 'Після завершення співпраці документи треба зберігати ще 5 років.',
    retention: (d: string) => `Зберігайте документи до ${d}.`,
    sectionPersons: '2. Особи: представники та кінцеві бенефіціарні власники',
    personsHint:
      'Кінцевий бенефіціарний власник – фізична особа, яка має понад 25% частки або вирішальний вплив на клієнта. Для ФОП це сам підприємець.',
    addPerson: 'Додати особу',
    roles: {
      representative: 'представник',
      beneficial_owner: 'кінцевий бенефіціар',
      client: 'клієнт (фізична особа)',
    },
    fullName: 'Прізвище, ім’я, по батькові',
    birthDate: 'Дата народження',
    citizenship: 'Громадянство',
    idNumber: 'РНОКПП',
    idDocument: 'Серія та номер документа',
    share: 'Частка %',
    control: 'Характер впливу',
    pep: 'PEP',
    remove: 'Видалити',
    encrypted: 'РНОКПП і номер документа зберігаються в базі зашифрованими.',
    sectionChecks: '3. Реєстри, PEP і санкції',
    registryChecked: 'Перевірено в ЄДР',
    registryDiscrepancy: 'Дані в ЄДР відрізняються від даних бюро',
    registryNote: 'Опис розбіжності',
    pepChecked: 'Перевірено статус PEP (декларація клієнта / пошук)',
    pepFound: 'Клієнт або бенефіціар є PEP, членом сім’ї PEP або пов’язаною особою',
    sanctionsChecked: 'Перевірено санкційні списки',
    sanctionsFound: 'Клієнт або бенефіціар є в санкційному списку',
    sanctionsStop:
      'Особа із санкційного списку: не встановлюйте і не продовжуйте ділові відносини та повідомте Держфінмоніторинг.',
    today: 'сьогодні',
    watchTitle: 'Zmiany w rejestrach',
    watchHint:
      'MiSK codziennie sprawdza status VAT w wykazie podatników VAT, jednoosobowe firmy także w CEIDG, a spółki w biuletynie KRS. O zmianie powiadamia księgową i zapisuje ją tutaj.',
    watchNames: { vat: 'Status VAT', ceidg: 'CEIDG', krs: 'KRS' } as Record<string, string>,
    watchChecked: 'ostatnio sprawdzono',
    watchSince: 'sprawdzane od',
    watchPending: 'Tej firmy jeszcze nie sprawdzono. Do sprawdzenia potrzebny jest poprawny NIP w danych firmy.',
    watchNone: 'Від початку перевірок змін не виявлено.',
    watchError: 'Не вдалося завантажити історію змін. Відкрийте картку ще раз.',
    openRegistry: 'Відкрити ЄДР',
    sectionRisk: '4. Оцінка ризику',
    riskHint:
      'Позначте, що стосується клієнта. MiSK рахує рівень ризику і дату наступного перегляду (високий – щороку, середній – кожні 2 роки, низький – кожні 3 роки).',
    computed: 'Розрахований ризик',
    override: 'Змінити вручну',
    overrideReason: 'Обґрунтування зміни рівня ризику',
    noOverride: 'без змін',
    reviewAt: 'Оцінку перевірено',
    nextReview: 'Наступний перегляд',
    notes: 'Примітки (напр. джерело коштів при високому ризику)',
    save: 'Зберегти картку',
    history: 'Історія змін',
    noHistory: 'Змін немає.',
  },
  factors: {
    pep: 'Клієнт або бенефіціар є політично значущою особою (PEP) або пов’язаний з нею',
    sanctions_country: 'Зв’язки з державою високого ризику, державою-агресором або під санкціями',
    unclear_owner: 'Неможливо встановити кінцевого бенефіціара або структура власності непрозора',
    cash_business: 'Діяльність з великою часткою готівки',
    risky_industry:
      'Галузь підвищеного ризику (криптовалюти, обмін валют, нерухомість, золото й мистецтво, азартні ігри, продаж авто)',
    remote_no_esign: 'Дистанційна верифікація без КЕП / Дія',
    new_business: 'Компанія працює менше року або часто змінює власників чи адресу',
    foreign_links: 'Часті операції з контрагентами за кордоном',
    unusual_behaviour: 'Нетипова поведінка: уникання надання інформації, операції без економічного сенсу',
    known_transparent: 'Клієнт відомий роками, прозора структура, місцева діяльність (знижує ризик)',
    sanctions_found: 'Знайдено в санкційному списку',
    registry_discrepancy: 'Розбіжність з ЄДР',
  } as Record<RiskFactorKey | 'sanctions_found' | 'registry_discrepancy', string>,
  // Transakcje
  tx: {
    intro: (th: string, lim: string) =>
      `За останні 12 місяців клієнтів: готівкові операції від ${th} (також кілька менших з тим самим контрагентом протягом 30 днів) і розрахунки готівкою між підприємствами понад ${lim}. Джерело: рахунки й документи, оплачені готівкою, та внесення і зняття готівки з виписок (Каса в Рахунках компанії).`,
    rate: (rate: string, date: string) => `Поріг перераховано за курсом ${rate} від ${date}.`,
    scanning: 'Перевіряю операції клієнтів…',
    none: 'Немає операцій на перевірку. 👍',
    showReviewed: 'Показати перевірені',
    kind: {
      cash_threshold: 'готівка від порогу',
      cash_linked: 'пов’язані операції',
      cash_limit: 'понад ліміт готівкових розрахунків',
    } satisfies Record<AmlFlagKind, string>,
    kindHint: {
      cash_threshold: 'Готівкова операція від 400 000 грн – порогова фінансова операція. Перевірте джерело коштів.',
      cash_linked:
        'Кілька менших готівкових платежів з тим самим контрагентом, разом від порогу – можливе дроблення операції.',
      cash_limit: 'Розрахунки готівкою між суб’єктами господарювання понад 50 000 грн на день обмежені НБУ.',
    } satisfies Record<AmlFlagKind, string>,
    dirIn: 'надходження готівки',
    dirOut: 'видача готівки',
    items: (n: number) => `${n} поз.`,
    ok: 'Без зауважень',
    suspicious: 'Підозріла – до реєстру',
    notePh: 'Примітка (напр. «клієнт надав договір купівлі авто»)',
    reviewed: { ok: 'перевірено – без зауважень', suspicious: 'позначено як підозрілу' },
    undo: 'Скасувати',
    failed: (n: number) => `Не вдалося перевірити ${n} клієнтів – спробуйте пізніше.`,
  },
  // Rejestr
  reports: {
    intro: (fiu: string, deadline: string) =>
      `Реєстр підозрілих операцій і повідомлень до ${fiu}. Повідомлення подається через Е-кабінет системи фінансового моніторингу ${deadline}. Клієнту не можна повідомляти про подання. Реєстр бачить лише ваше бюро.`,
    add: 'Додати запис',
    openFiu: 'Відкрити Держфінмоніторинг',
    empty: 'Реєстр порожній.',
    client: 'Клієнт',
    txDate: 'Дата операції',
    amount: 'Сума',
    description: 'Опис обставин (що викликає підозру)',
    status: 'Рішення',
    statuses: { draft: 'на рішення', sent: 'повідомлення подано', not_sent: 'не повідомляємо' },
    reason: 'Обґрунтування рішення',
    sentAt: 'Дата подання',
    reference: 'Номер повідомлення',
    save: 'Зберегти запис',
    saved: 'Запис збережено',
    noClient: 'без клієнта',
  },
  // Biuro
  office: {
    responsible: 'Відповідальний працівник за фінмоніторинг',
    responsibleRole: 'Посада',
    adopted: 'Правила фінмоніторингу затверджено',
    reviewed: 'Останній перегляд правил',
    riskAssessment: 'Оцінка ризиків бюро (оновлюйте щонайменше кожні 2 роки)',
    whistleblowing: 'Бюро має порядок анонімного повідомлення працівниками про порушення',
    save: 'Зберегти',
    saved: 'Збережено',
    procTitle: 'Procedura AML biura',
    procHint:
      'MiSK pilnuje zmian w ustawie AML. Gdy zmienią się przepisy, na których opiera się procedura, powiadomi biuro i przygotuje nową wersję do zatwierdzenia. Jeśli biuro ma własne postanowienia, dopisz je do wydruku.',
    procCurrent: 'Przyjęta procedura jest zgodna z obecnym brzmieniem ustawy.',
    procOutdated: 'Ustawa AML się zmieniła. Sprawdź zmiany i zatwierdź nową wersję procedury.',
    procNone: 'Otwórz procedurę z danymi biura, sprawdź ją i zatwierdź. Od tej chwili MiSK będzie jej pilnować.',
    procTextFrom: 'brzmienie z',
    procWas: 'Було',
    procIs: 'Jest',
    procAdopt: 'Затвердити правила',
    procAdoptNew: 'Затвердити нову версію',
    procOpen: 'Otwórz i wydrukuj',
    procAdopted: 'Правила затверджено. Роздрукуйте і підпишіть.',
    procNeedPerson: 'Спочатку вкажіть відповідальну особу і натисніть «Зберегти».',
    procStale: 'Тим часом змінилися норми. Оновіть сторінку і перевірте нову версію.',
    procUpcoming: 'Ogłoszone nowelizacje ustawy AML (data wejścia w życie)',
    procVersions: 'Прийняті версії',
    procVersion: 'Wersja',
    trainings: 'Навчання працівників з фінмоніторингу',
    trainingsHint:
      'Відповідальний працівник і працівники, що виконують обов’язки з фінмоніторингу, мають проходити навчання. MiSK нагадає, коли з останнього мине рік.',
    person: 'Особа',
    date: 'Дата',
    topic: 'Тема / організатор',
    addTraining: 'Додати навчання',
    sigiifTitle: 'Złóż wniosek o dostęp do nowego systemu GIIF (SIGIIF)',
    sigiif:
      'Każde biuro, które prowadzi księgi klientów, musi wystąpić o konto w SIGIIF. Biuro, które do 31.12.2026 przekazało GIIF formularz identyfikujący, składa wniosek od 16.02 do 2.03.2027. Pozostałe biura od 3.03 do 31.05.2027, ale zawsze przed pierwszym zawiadomieniem. Za brak wniosku grozi kara.',
    sigiifNeed:
      'Przygotuj: NIP i adres biura, adres do e-Doręczeń, dane osoby składającej wniosek i osoby odpowiedzialnej za AML. Gdy składa ktoś spoza KRS lub CEIDG, potrzebne jest podpisane elektronicznie upoważnienie.',
    sigiifNow: {
      before: 'Wnioski biur ruszają 16.02.2027.',
      registered: 'Teraz: czas dla biur z przekazanym formularzem, do 2.03.2027.',
      others: 'Teraz: czas dla pozostałych biur, do 31.05.2027.',
    },
    sigiifLaw: 'Dz.U. 2026 poz. 1801, art. 9',
    trainingDue: 'З останнього навчання минув рік – заплануйте наступне.',
    riskDue: 'Оцінці ризиків бюро понад 2 роки – оновіть її.',
    noTrainings: 'Навчань немає.',
  },
  taxId: 'Код',
  events: {
    card_created: 'створено картку',
    card_updated: 'змінено картку',
    tx_reviewed: 'перевірено операцію',
    tx_review_undone: 'скасовано перевірку операції',
    report_created: 'додано запис до реєстру повідомлень',
    report_updated: 'змінено запис у реєстрі повідомлень',
    procedure_adopted: 'затверджено правила фінмоніторингу',
  } as Record<string, string>,
  errors: {
    load: 'Не вдалося завантажити дані AML',
    save: 'Не вдалося зберегти',
    forbidden: 'Немає доступу до цього клієнта',
  },
}

/** Wzór wewnętrznej procedury AML biura (do wydruku). Dane w nawiasach uzupełnia biuro. */
export function procedureText(o: { office: string; responsible: string | null; adopted: string | null }): {
  title: string
  print: string
  signPlace: string
  signWho: string
  sections: { h: string; p: string[] }[]
} {
  const who = o.responsible || '[ПІБ відповідального працівника]'
  return {
    print: 'Друк / PDF',
    signPlace: 'місто, дата',
    signWho: 'підпис керівника',
    title: `Правила фінансового моніторингу – ${o.office}`,
    sections: [
      {
        h: '1. Підстава та сфера',
        p: [
          `Правила виконують вимоги ${AML_COUNTRY.law} щодо послуг з бухгалтерського обліку та податкового консультування, які надає ${o.office}, коли бюро бере участь у фінансових операціях клієнтів.`,
          `Дата затвердження: ${o.adopted || '[дата]'}. Правила переглядаються при зміні законодавства і щонайменше раз на рік.`,
        ],
      },
      {
        h: '2. Відповідальний працівник',
        p: [
          `Відповідальний працівник за проведення фінансового моніторингу – ${who} (призначається наказом; для ФОП не обов’язково). Він веде реєстр повідомлень, вирішує щодо подання повідомлень до Держфінмоніторингу через Е-кабінет і забезпечує навчання працівників.`,
        ],
      },
      {
        h: '3. Оцінка ризиків бюро',
        p: [
          'Бюро оцінює ризики відмивання коштів і фінансування тероризму за видами клієнтів, послуг, географією та каналами надання послуг і оновлює оцінку щонайменше кожні 2 роки.',
        ],
      },
      {
        h: '4. Належна перевірка клієнта',
        p: [
          'До укладення договору бюро ідентифікує та верифікує клієнта, встановлює кінцевого бенефіціарного власника (з витягом з ЄДР), мету та характер ділових відносин, перевіряє статус PEP і санкційні списки (зокрема державу-агресора) та записує оцінку ризику до картки AML клієнта в MiSK.',
          'Оцінка ризику оновлюється: при високому ризику щороку, середньому – кожні 2 роки, низькому – кожні 3 роки, а також після кожної суттєвої зміни у клієнта.',
          'При високому ризику застосовуються посилені заходи: згода відповідального працівника, встановлення джерела коштів і частіший моніторинг.',
          'Розбіжності між ЄДР і даними бюро повідомляються держателю реєстру.',
        ],
      },
      {
        h: '5. Моніторинг операцій',
        p: [
          `Бюро аналізує операції клієнтів, зокрема готівкові операції від ${AML_COUNTRY.threshold.amount.toLocaleString('uk-UA')} грн, пов’язані операції та платежі без економічного сенсу (список «Операції на перевірку» в MiSK). Кожен сумнів описується, рішення ухвалює відповідальний працівник.`,
        ],
      },
      {
        h: '6. Повідомлення до Держфінмоніторингу',
        p: [
          `Про підозрілі операції бюро повідомляє Держфінмоніторинг через Е-кабінет ${AML_COUNTRY.reportDeadline}. Рішення та обґрунтування записуються в реєстр повідомлень. Розголошувати клієнту чи третім особам факт подання заборонено. Щорічну звітність (форма № 2-фін мон) бюро подає у визначені строки.`,
        ],
      },
      {
        h: '7. Зберігання документів',
        p: [
          'Картки клієнтів, копії документів, аналізи та повідомлення зберігаються не менше 5 років після завершення ділових відносин з клієнтом.',
        ],
      },
      {
        h: '8. Навчання та повідомлення про порушення',
        p: [
          'Відповідальний працівник і працівники, що виконують обов’язки з фінмоніторингу, проходять навчання при призначенні та щонайменше раз на рік. Працівники можуть анонімно повідомити про порушення; викривач захищений.',
        ],
      },
    ],
  }
}

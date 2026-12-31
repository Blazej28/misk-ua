import { APP_LOCALE, APP_TIME_ZONE } from '@/lib/country'
/**
 * MiSKa jako asystentka – teksty i słowa poleceń wersji UA (jedyny plik akcji różny między krajami).
 * Logika: assistant-actions-core.ts (identyczna w PL, SK, UA). Słowa po normalizacji (małe litery, bez znaków
 * diakrytycznych: й → и, ї → і); rozumiemy ukraiński, rosyjski i polski. Bez \b – w JS nie działa przy cyrylicy.
 */
const n = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ł/g, 'l')

const alt = (xs: string[]) => xs.map(n).join('|')

const PREFIX = ['будь ласка', 'можеш', 'можете', 'міска', 'пожалуйста', 'proszę', 'możesz']
const VERBS = [
  'відкрий',
  'відкрийте',
  'відкрити',
  'перейди',
  'перейдіть',
  'перейдемо',
  'зайди',
  'перенеси мене',
  'покажи екран',
  'покажи сторінку',
  'открой',
  'перейди',
  'otwórz',
  'przejdź',
  'idź',
  'wejdź',
]
const AFTER = ['мені', 'мне', 'mi']
const PREPS = ['до', 'на', 'в', 'у', 'во', 'do', 'na', 'w']
const NOUNS = ['екран', 'сторінку', 'вкладку', 'вікно', 'розділ', 'ekran', 'stronę', 'zakładkę']

/** Polecenie „відкрий екран” na POCZĄTKU wiadomości (tekst znormalizowany). */
export const OPEN_VERBS = new RegExp(
  `^(?:(?:${alt(PREFIX)}) )?(?:${alt(VERBS)})(?: (?:${alt(AFTER)}))?(?: (?:${alt(PREPS)}))?(?: (?:${alt(NOUNS)}))?(?=\\s|$)`,
)

/** Słowa bez znaczenia w nazwie ekranu. */
export const SCREEN_STOP_WORDS = [
  'екран',
  'сторінка',
  'сторінку',
  'вкладка',
  'вкладку',
  'вікно',
  'розділ',
  'мої',
  'мій',
  'моя',
  'мені',
  'будь',
  'ласка',
  'і',
  'та',
  'в',
  'у',
  'до',
  'на',
  'з',
  'ekran',
  'strona',
  'strone',
  'zakladka',
  'zakladke',
  'okno',
  'widok',
  'moje',
  'moj',
  'moja',
  'mi',
  'prosze',
  'tam',
  'gdzie',
  'sa',
  'jest',
  'i',
  'oraz',
  'w',
  'z',
  'do',
  'na',
]

/** Inne nazwy tych samych ekranów (cała prośba → nazwa z menu). */
export const SCREEN_ALIASES: Record<string, string> = {
  pulpit: 'Panel klienta',
  start: 'Panel klienta',
  'strona glowna': 'Panel klienta',
  dokumenty: 'Moje dokumenty',
  maile: 'Poczta',
  mail: 'Poczta',
  skrzynka: 'Poczta',
  'skrzynke pocztowa': 'Poczta',
  bank: 'Rachunki firmy',
  konto: 'Rachunki firmy',
  'konto firmowe': 'Rachunki firmy',
  wyciagi: 'Rachunki firmy',
  pracownicy: 'Pracownicy',
  kadry: 'Kadry',
  oferty: 'Oferty',
  projekty: 'Projekty',
  budowy: 'Projekty',
  faktury: 'Faktury',
  закупівлі: 'Закупівлі – вхідні рахунки',
  витрати: 'Закупівлі – вхідні рахунки',
  'вхідні рахунки': 'Закупівлі – вхідні рахунки',
  продажі: 'Продажі – виставлені рахунки',
  'виставлені рахунки': 'Продажі – виставлені рахунки',
  документи: 'Moje dokumenty',
  пошта: 'Poczta',
  'електронна пошта': 'Poczta',
  листи: 'Poczta',
  банк: 'Rachunki firmy',
  рахунки: 'Faktury',
  'рахунки фактури': 'Faktury',
  податки: 'Податки та ЄСВ',
  єсв: 'Податки та ЄСВ',
  кадри: 'Kadry',
  працівники: 'Pracownicy',
  проєкти: 'Projekty',
  проекти: 'Projekty',
  пропозиції: 'Oferty',
  повідомлення: 'Wiadomości',
}

/**
 * Ekrany spoza menu: pochodne dodawane, gdy osoba widzi ekran `needs` (zakładki Faktur),
 * a bez `needs` – zawsze (ekrany otwarte dla każdego zalogowanego, np. kreator zakładania firmy).
 */
export const EXTRA_SCREENS: { title: string; href: string; needs: string }[] = [
  { title: 'Закупівлі – вхідні рахунки', href: '/invoices?tab=purchases', needs: '/invoices' },
  { title: 'Продажі – виставлені рахунки', href: '/invoices?tab=sales', needs: '/invoices' },
]

export const AT = {
  opening: (title: string) => `Відкриваю «${title}».`,
  goingBack: 'Повертаюся на попередню сторінку.',
  guideTitle: (t: string) => `Крок за кроком: ${t}`,
  guideProgress: (d: number, n: number) => `${d} z ${n}`,
  guideOpen: 'Otwórz',
  guideDone: 'Gotowe – wszystkie kroki zrobione.',
  notFound: (target: string, list: string[]) =>
    list.length
      ? `Не знаю точно, який екран відкрити для «${target}». На вибір: ${list.map(t => `«${t}»`).join(', ')}. Скажіть або напишіть, який саме.`
      : '',
  copied: (label: string) => `Скопійовано в буфер обміну: ${label}. Вставте Ctrl+V.`,
  copiedShort: 'Скопійовано в буфер обміну.',
  copyButton: 'Копіювати',
  copyFailed: 'Браузер не дозволив скопіювати автоматично – натисніть «Копіювати» під відповіддю.',
  mailOpened: 'Чернетка листа відкрита в Пошті. Перевірте її та натисніть «Надіслати».',
  mailNoAccount: 'Спочатку додайте скриньку в Пошті (меню → Пошта → «Додати скриньку»), потім я підготую лист.',
  pipOpen: 'Вікно поверх інших',
  pipHint: 'Вікно поверх інших: MiSKa в маленькому вікні над іншими програмами (Chrome, Edge)',
  pipBack: 'Повернути у віконце на сторінці',
  undoButton: 'Скасувати дію',
  undoneLabel: 'Скасовано.',
  undoneText: (number: string) => `Скасовано: рахунок ${number} повернувся до попереднього стану оплати.`,
  modeVoice: 'Голос',
  modeText: 'Текст',
  modeHint: 'Голос: MiSKa говорить і слухає. Текст: лише пишете й читаєте (MiSKa мовчить).',
  reminderPushTitle: 'Нагадування від MiSKa',
  reminderSaved: (when: string) => `Нагадаю: ${when}`,
  reminderCancelled: 'Нагадування скасовано.',
  reminderDue: (text: string) => `⏰ Нагадування: ${text}`,
  // etap 5: poranny brief, nietypowe rzeczy, sugestie
  briefPushTitle: 'Ранковий огляд від MiSKa',
  briefDue: (text: string) => `☀️ Ранковий огляд\n${text}`,
  briefOn: (hour: number) => `Ранковий огляд увімкнено – у робочі дні о ${hour}:00`,
  briefOff: 'Ранковий огляд вимкнено',
  briefFallback: (name: string) =>
    `Доброго ранку! Сьогодні не вдалося скласти огляд для ${name} – запитайте мене «що сьогодні?».`,
  anomalyOk: 'Позначено як усе гаразд – більше не показуватиму',
  suggestionSaved: 'Передано команді MiSK',
  suggestionPushTitle: 'MiSKa: ваша пропозиція',
  suggestionDone: (text: string, solution: string) => `💡 Ваша пропозиція «${text}» – готово: ${solution}`,
  undoDone: 'Скасовано.',
  // etap 7: windykacja
  confirmDunning: (on: boolean, before: number, after: number[]) =>
    on
      ? `Зберегти план: нагадування про оплату ${before ? `за ${before} дн. до строку і ` : ''}${after.length ? `через ${after.join(', ')} дн. після строку` : 'без нагадувань після строку'}? Нагадування надходитимуть клієнтам з e-mail автоматично.`
      : 'Вимкнути автоматичні нагадування про оплату?',
  dunningSaved: 'Збережено: план нагадувань про оплату.',
  undoneDunning: 'Скасовано: план нагадувань повернувся до попереднього.',
  unpaidResetDone: (n: number, total: string, failed: number) =>
    `Позначено оплаченими рахунки закупівлі: ${n}, разом ${total}. Скасувати можна в меню акаунта → «Скасувати дію».${failed ? ` Не вдалося позначити: ${failed}.` : ''}`,
  dunningOpen: 'Налаштування нагадувань',
  dunningPaused: (n: number) => `Нагадування призупинено для ${n} рах.`,
  // etap 9: MiSKa dla biura
  switchedCompany: (name: string) => `Перемкнено на компанію ${name}`,
  switchFailed: 'Не можу перемкнути на цю компанію – виберіть її в «Змінити компанію».',
  // etap 10: dziennik działań, pamięć, „pytaj przed zmianą”
  logOpen: 'Журнал дій MiSKa',
  logTitle: 'Що зробила MiSKa (14 днів)',
  logClose: 'Назад до розмови',
  logEmpty: 'Поки нічого – тут буде кожна зміна, зроблена MiSKa, з кнопкою «Скасувати».',
  logUndo: 'Скасувати',
  logUndone: 'скасовано',
  logNoUndo: 'без скасування',
  logLocale: 'uk-UA',
  askFirstLabel: 'Питай перед кожною зміною',
  askFirstHint: 'MiSKa спершу спитає «Зробити…?», перш ніж поставити нагадування, ранковий огляд чи щось змінити.',
  memoryTitle: "MiSKa пам'ятає про вас",
  memoryEmpty: "Нічого. Скажіть, напр., «запам'ятай, що мені потрібні суми з ПДВ».",
  memoryForget: 'Забути',
  memorySaved: (t: string) => `Запам'ятовано: ${t}`,
  memoryForgot: (t: string) => `Забуто: ${t}`,
  askFirstSet: (on: boolean) => (on ? 'Увімкнено: питаю перед кожною зміною' : 'Вимкнено: питання перед кожною зміною'),
  pinned: 'Вікно MiSKa залишається відкритим під час переходу між екранами.',
  // etap 2: zapis / wysyłka po potwierdzeniu
  confirmEmail: (kind: 'invoice' | 'reminder' | 'demand', number: string, to: string) =>
    `Надіслати ${kind === 'reminder' ? 'нагадування про оплату рахунку' : kind === 'demand' ? 'вимогу про оплату рахунку' : 'рахунок'} ${number} на адресу ${to}?`,
  confirmPaid: (number: string, paid: boolean) =>
    paid ? `Позначити рахунок ${number} як оплачений?` : `Скасувати оплату рахунку ${number} (неоплачений)?`,
  confirmSendButton: 'Надіслати',
  confirmSaveButton: 'Зберегти',
  confirmCancelButton: 'Скасувати',
  confirmOpenButton: 'Відкрити рахунок',
  confirmVoiceHint: 'Можете також сказати або написати «так» чи «ні».',
  confirmSent: (kind: 'invoice' | 'reminder' | 'demand', number: string, to: string) =>
    `Надіслано: ${kind === 'reminder' ? 'нагадування' : kind === 'demand' ? 'вимогу про оплату' : 'рахунок'} ${number} на ${to}.`,
  confirmSaved: (number: string, paid: boolean) =>
    paid ? `Збережено: рахунок ${number} оплачений.` : `Збережено: рахунок ${number} неоплачений.`,
  confirmCancelled: 'Скасовано – нічого не надіслано і не змінено.',
  confirmFailed: (msg: string) => `Не вдалося: ${msg}`,
  confirmNoEmail: 'Надсилання листів у цій версії не налаштоване – надішліть рахунок з його екрана або з Пошти.',
  confirmDoneLabel: 'Готово.',
  confirmErrorLabel: 'Не вдалося – подробиці у відповіді нижче.',
  // zapisy narzędzi MiSKi dopiero po kliknięciu „Zapisz” (przegląd 15.12, F-15) – lib/si-msk/pending-writes-core.ts
  pw: {
    dunningPause: (who: string) => `Призупинити автоматичні нагадування про оплату для: ${who}?`,
    anomalyOk: (key: string) => `Позначити як «усе гаразд» і більше не показувати? (${key})`,
    reminderAdd: (text: string, when: string) => `Додати до календаря MiSK: «${text}» – ${when}?`,
    reminderCancel: 'Скасувати це нагадування?',
    briefOn: (hour: number) => `Увімкнути ранковий огляд у робочі дні о ${hour}:00?`,
    briefOff: 'Вимкнути ранковий огляд?',
    myMenu: (hide: boolean, label: string) =>
      hide
        ? `Приховати «${label}» лише у вашому меню? Модуль працює далі для компанії і для вас.`
        : `Знову показати «${label}» у вашому меню?`,
    myTab: (hide: boolean, label: string) =>
      hide
        ? `Приховати вкладку «${label}» лише у вашому меню? Решта модуля і збережені дані залишаться.`
        : `Знову показати вкладку «${label}» у вашому меню?`,
    companyTab: (hide: boolean, label: string) =>
      hide
        ? `Приховати вкладку «${label}» в меню всієї компанії? Вона зникне в усіх, крім бухгалтера, а решта модуля і збережені дані залишаться.`
        : `Знову показати вкладку «${label}» в меню всієї компанії?`,
    module: (on: boolean, label: string) =>
      on
        ? `Увімкнути модуль «${label}» для всієї компанії? Він з’явиться в меню всіх осіб відповідно до їхніх прав.`
        : `Вимкнути модуль «${label}» для всієї компанії? Він зникне з меню всіх, крім бухгалтера, а збережені дані залишаться.`,
    suggestion: (text: string) => `Передати команді MiSK: «${text}»?`,
    memorySave: (text: string) => `Запам’ятати: «${text}»?`,
    memoryForget: (text: string) => `Забути: «${text}»?`,
    askFirst: (on: boolean) => (on ? 'Запитувати вас перед кожною зміною?' : 'Не запитувати перед кожною зміною?'),
    logUndo: (nr: number | null) =>
      nr ? `Скасувати дію № ${nr} з журналу MiSKи?` : 'Скасувати останню дію з журналу MiSKи?',
    absence: (who: string, from: string, to: string) =>
      `Записати відсутність: ${who}, ${from === to ? from : `${from} – ${to}`}?`,
    absenceMe: 'Ty',
    posting: (who: string, country: string, from: string, to: string) =>
      `Записати нове відрядження за кордон: ${who} → ${country}, ${from} – ${to}?`,
    a1: (who: string) => `Записати дані A1 / повідомлення для: ${who}?`,
    tripPin: (what: string, who: string) =>
      `Прикріпити «${what}» до відрядження${who ? ` (${who})` : ''} і перерахувати?`,
    // Pytania z danymi znalezionego rekordu (audyt 360, SEC-11)
    tripPinDoc: (o: { kind: string; label: string; date: string; amount: string; trip: string; company: boolean }) =>
      `Прикріпити: ${o.kind} «${o.label}»${o.date ? ` z ${o.date}` : ''} на ${o.amount} до відрядження: ${o.trip} (${o.company ? 'оплатила компанія' : 'оплатив працівник, повернення у відрядженні'}) і перерахувати?`,
    dunningPauseInvoices: (n: number, buyers: string, numbers: string) =>
      `Призупинити нагадування про оплату для рахунків: ${n} (${numbers}), покупець: ${buyers}?`,
    unpaidReset: (n: number, total: string, before: string, kept: number) =>
      `Позначити оплаченими неоплачені рахунки закупівлі до ${before}: ${n}, разом ${total}?${kept ? ` Рахунки, строк оплати яких ще не настав (${kept}), залишаться неоплаченими.` : ''} Жоден рахунок не зникне, зміну можна скасувати.`,
    logUndoEntry: (label: string) => `Скасувати дію: «${label}»?`,
    reminderCancelEntry: (text: string, when: string) => `Скасувати нагадування «${text}» (${when})?`,
    a1For: (posting: string, what: string) => `Записати у відрядженні ${posting}: ${what}?`,
    generic: 'Зберегти цю зміну?',
    openScreen: 'Otwórz ekran',
    done: 'Zapisane.',
    waiting:
      'ЩЕ НІЧОГО НЕ ЗБЕРЕЖЕНО. Людина бачить картку із запитанням і кнопкою «Зберегти» – скажи одним реченням, що чекаєш на її підтвердження (можна також написати «так»). Не кажи, що збережено.',
    waitingWhatsApp:
      'ЩЕ НІЧОГО НЕ ЗБЕРЕЖЕНО. Запитання з проханням відповісти ТАК або НІ програма допише сама під твоєю відповіддю, тож не повторюй його. Не кажи, що збережено.',
    onePerReply:
      'В одній відповіді може чекати лише одна зміна. Другу НЕ підготовлено: скажи, щоб людина попросила про неї після підтвердження першої.',
    droppedForInvoice: (question: string) =>
      `Друга зміна не чекає на підтвердження, і я нічого не зберегла: «${question}» Попросіть про неї ще раз після рахунку.`,
    expired: 'Це підтвердження вже неактуальне – попросіть MiSKу ще раз.',
    waAsk: 'Відповідайте ТАК, щоб зберегти, або НІ.',
    waCancelled: 'Скасовано – нічого не збережено.',
  },
}

/** Odpowiedź na przycisk potwierdzenia w rozmowie (po znormalizowaniu: małe litery, bez polskich znaków). */
export const CONFIRM_YES = [
  'так',
  'так надішли',
  'надішли',
  'надсилай',
  'підтверджую',
  'збережи',
  'ок',
  'окей',
  'добре',
  'звісно',
  'да',
  'отправь',
  'wyślij',
].map(n)
export const CONFIRM_NO = [
  'ні',
  'нет',
  'скасуй',
  'скасувати',
  'не надсилай',
  'не зберігай',
  'стоп',
  'залиш',
  'nie',
  'anuluj',
].map(n)

/** Dopisek do instrukcji modelu, gdy odpowiedź będzie czytana na głos (tryb rozmowy). */
export const VOICE_RULE =
  'TRYB ROZMOWY GŁOSOWEJ: odpowiedź zostanie przeczytana na głos po ukraińsku. Najwyżej 2 krótkie zdania (do ok. 35 słów), mówione, naturalne, po ukraińsku. Bez list, tabel, nagłówków, pogrubień, emotikon i adresów stron – zamiast linku otwórz ekran narzędziem otworz_ekran i powiedz „Відкриваю …”. Kwoty zaokrąglaj do pełnych hrywien, chyba że ktoś pyta o kopiejki.'

/** Dopisek o akcjach asystentki (reguła 12 instrukcji modelu). */
export const ACTIONS_RULE = `12. Jesteś też osobistą asystentką: masz narzędzia, które wykonują czynności w oknie tej osoby. otworz_ekran – otwiera ekran aplikacji z listy (gdy ktoś prosi „відкрий”, „покажи”, „перейди до”, albo gdy pokazanie ekranu najlepiej odpowiada na pytanie „де …”); okno MiSKi zostaje otwarte. kopiuj_do_schowka – kopiuje gotowy tekst (np. IBAN, ЄДРПОУ, РНОКПП, kwotę, treść), gdy ktoś prosi „скопіюй”. napisz_maila – przygotowuje szkic maila pod dyktando („напиши лист …”, „відповідай на цей лист, що …”) po ukraińsku, chyba że osoba dyktuje w innym języku; szkic otwiera się w Poczcie i osoba sama klika „Wyślij” – nigdy nie pisz, że mail został wysłany. Przepisz treść dyktowaną poprawnie (interpunkcja, wielkie litery, uprzejmy ton, forma „ви”), nie dodawaj faktów, kwot ani obietnic, których nie podyktowano. Adres odbiorcy wpisuj tylko, gdy padł albo jest w danych; inaczej zostaw pusty. Po użyciu narzędzia odpowiedz jednym krótkim zdaniem po ukraińsku, co zrobiłaś. Nie wymyślaj ekranów spoza listy narzędzia otworz_ekran.`

/** Przypomnienia MiSKi: strefa czasowa i format daty wersji. */
export const REMINDER_TZ = APP_TIME_ZONE
export const REMINDER_LOCALE = 'uk-UA'

/** Reguła 13a instrukcji modelu: MiSKa jako księgowa – wyliczenia z danych i oficjalne źródła kraju. */
export const SOURCES_RULE =
  '13a. Księgowa: pytania o ПДВ, єдиний податок, ПДФО, ЄСВ i terminy licz z danych firmy (blok danych, narzędzia co_dzis, suma_zakupow) i w jednym zdaniu po ukraińsku podaj, z czego to wynika. Gdy opierasz się na przepisie, dodaj na końcu jeden link do oficjalnego źródła – TYLKO z tej listy, bez wymyślania podstron: https://tax.gov.ua (податки, ЄСВ, терміни), https://zakon.rada.gov.ua (закони), https://diia.gov.ua (послуги для бізнесу). Ostateczne kwoty potwierdza księgowa – mów to tylko przy decyzjach.'

/** Etap 5: poranny brief – model układa krótkie podsumowanie dnia z planu i nietypowych rzeczy. */
export const BRIEF_PROMPT =
  'Ти MiSKa, асистентка-бухгалтерка. З даних нижче напиши РАНКОВИЙ ОГЛЯД українською: почни з «Доброго ранку!», далі 3–5 коротких рядків (кожен з «• »), найтерміновіше спершу (прострочене, сьогодні, завтра, цей тиждень), суми округлені до гривень, а наприкінці один рядок «Увага:» лише якщо є незвичні речі (дублі, незвична сума, новий рахунок одержувача). Без вступів, без markdown, крім «• », нічого не вигадуй – лише те, що є в даних (дані польською, переклади сама). Якщо нічого термінового: один рядок, що сьогодні спокійно.'

/** Etap 5b: życzenia użytkowników (reguła 13b) i okazjonalne pytanie o potrzeby. */
export const FEEDBACK_RULE = `13b. Слухай потреби: коли людина каже, що їй чогось бракує, «було б добре, якби…», «знадобилося б…», «шкода, що не можна…», або описує проблему, яку програма не вирішує – одразу запиши це інструментом zapisz_sugestie (не питаючи згоди) і одним реченням скажи, що передала це команді MiSK. Для перевірки попереджень використовуй інструмент anomalie, а для ранкового огляду – poranny_brief.`
export const FEEDBACK_ASK = `13c. У ЦІЙ відповіді після відповіді на питання додай одне коротке, привітне питання, напр. «Чи є щось, чого вам бракує в програмі, або з чим я могла б ще допомогти?». Коли людина відповість – запиши це інструментом zapisz_sugestie з po_pytaniu = true.`

/** Etap 6: prognoza gotówki – waluta główna wersji (inne rachunki pomijane). */
export const CASH_CURRENCY = 'UAH'

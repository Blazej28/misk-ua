/**
 * MiSKA jako asystentka – teksty i słowa poleceń wersji UA (jedyny plik akcji różny między krajami).
 * Logika: assistant-actions-core.ts (identyczna w PL, SK, UA). Słowa po normalizacji (małe litery, bez znaków
 * diakrytycznych: й → и, ї → і); rozumiemy ukraiński, rosyjski i polski. Bez \b – w JS nie działa przy cyrylicy.
 */
const n = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ł/g, 'l')
const alt = (xs: string[]) => xs.map(n).join('|')

const PREFIX = ['будь ласка', 'можеш', 'можете', 'міска', 'пожалуйста', 'proszę', 'możesz']
const VERBS = ['відкрий', 'відкрийте', 'відкрити', 'перейди', 'перейдіть', 'перейдемо', 'зайди', 'перенеси мене', 'покажи екран', 'покажи сторінку', 'открой', 'перейди', 'otwórz', 'przejdź', 'idź', 'wejdź']
const AFTER = ['мені', 'мне', 'mi']
const PREPS = ['до', 'на', 'в', 'у', 'во', 'do', 'na', 'w']
const NOUNS = ['екран', 'сторінку', 'вкладку', 'вікно', 'розділ', 'ekran', 'stronę', 'zakładkę']

/** Polecenie „відкрий екран” na POCZĄTKU wiadomości (tekst znormalizowany). */
export const OPEN_VERBS = new RegExp(`^(?:(?:${alt(PREFIX)}) )?(?:${alt(VERBS)})(?: (?:${alt(AFTER)}))?(?: (?:${alt(PREPS)}))?(?: (?:${alt(NOUNS)}))?(?=\\s|$)`)

/** Słowa bez znaczenia w nazwie ekranu. */
export const SCREEN_STOP_WORDS = ['екран', 'сторінка', 'сторінку', 'вкладка', 'вкладку', 'вікно', 'розділ', 'мої', 'мій', 'моя', 'мені', 'будь', 'ласка', 'і', 'та', 'в', 'у', 'до', 'на', 'з', 'ekran', 'moje']

/** Inne nazwy tych samych ekranów (cała prośba → nazwa w menu). */
export const SCREEN_ALIASES: Record<string, string> = {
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

/** Ekrany pochodne: dodawane do listy, gdy osoba widzi ekran `needs` (zakładki Faktur). */
export const EXTRA_SCREENS: { title: string; href: string; needs: string }[] = [
  { title: 'Закупівлі – вхідні рахунки', href: '/invoices?tab=purchases', needs: '/invoices' },
  { title: 'Продажі – виставлені рахунки', href: '/invoices?tab=sales', needs: '/invoices' },
]

/** Słowa kończące rozmowę głosową (cała wypowiedź, znormalizowana). */
export const END_CONVERSATION = new RegExp(
  `^(?:${alt(['кінець', 'завершити', 'заверши розмову', 'кінець розмови', 'стоп', 'дякую це все', 'це все', 'до побачення', 'хватит', 'конец', 'koniec', 'to wszystko'])})\\s*$`,
)

export const AT = {
  opening: (title: string) => `Відкриваю «${title}».`,
  notFound: (target: string, list: string[]) =>
    list.length ? `Не знаю точно, який екран відкрити для «${target}». На вибір: ${list.map(t => `«${t}»`).join(', ')}. Скажіть або напишіть, який саме.` : '',
  copied: (label: string) => `Скопійовано в буфер обміну: ${label}. Вставте Ctrl+V.`,
  copiedShort: 'Скопійовано в буфер обміну.',
  copyButton: 'Копіювати',
  copyFailed: 'Браузер не дозволив скопіювати автоматично – натисніть «Копіювати» під відповіддю.',
  mailOpened: 'Чернетка листа відкрита в Пошті. Перевірте її та натисніть «Надіслати».',
  mailNoAccount: 'Спочатку додайте скриньку в Пошті (меню → Пошта → «Додати скриньку»), потім я підготую лист.',
  convStart: 'Голосова розмова',
  convStartHint: 'Увімкніть розмову: ви говорите, MiSKA відповідає голосом і далі слухає',
  convEnd: 'Завершити розмову',
  convListening: 'Слухаю…',
  convThinking: 'Думаю…',
  convSpeaking: 'Говорю… (можете перебити)',
  convInterrupt: 'Перервати',
  convPaused: 'Розмову призупинено – я нічого не почула.',
  convResume: 'Продовжити',
  convEnded: 'Розмову завершено.',
  convUnsupported: 'Цей браузер не розпізнає мову наживо. Використайте Chrome, Edge або Safari.',
  pipOpen: 'Вікно поверх інших',
  pipHint: 'Вікно поверх інших: MiSKA в маленькому вікні над іншими програмами (Chrome, Edge)',
  pipBack: 'Повернути у віконце на сторінці',
  undoButton: 'Скасувати дію',
  undoneLabel: 'Скасовано.',
  undoneText: (number: string) => `Скасовано: рахунок ${number} повернувся до попереднього стану оплати.`,
  modeVoice: 'Голос',
  modeText: 'Текст',
  modeHint: 'Голос: MiSKA говорить і слухає. Текст: лише пишете й читаєте (MiSKA мовчить).',
  reminderPushTitle: 'Нагадування від MiSKA',
  reminderSaved: (when: string) => `Нагадаю: ${when}`,
  reminderCancelled: 'Нагадування скасовано.',
  reminderDue: (text: string) => `⏰ Нагадування: ${text}`,
  // etap 5: ранковий огляд, незвичні речі, пропозиції
  briefPushTitle: 'Ранковий огляд від MiSKA',
  briefDue: (text: string) => `☀️ Ранковий огляд\n${text}`,
  briefOn: (hour: number) => `Ранковий огляд увімкнено – у робочі дні о ${hour}:00`,
  briefOff: 'Ранковий огляд вимкнено',
  briefFallback: (name: string) => `Доброго ранку! Сьогодні не вдалося скласти огляд для ${name} – запитайте мене «що сьогодні?».`,
  anomalyOk: 'Позначено як усе гаразд – більше не показуватиму',
  suggestionSaved: 'Передано команді MiSK',
  suggestionPushTitle: 'MiSKA: ваша пропозиція',
  suggestionDone: (text: string, solution: string) => `💡 Ваша пропозиція «${text}» – готово: ${solution}`,
  undoDone: 'Скасовано.',
  // etap 7: стягнення боргів
  confirmDunning: (on: boolean, before: number, after: number[]) =>
    on
      ? `Зберегти план: нагадування про оплату ${before ? `за ${before} дн. до строку і ` : ''}${after.length ? `через ${after.join(', ')} дн. після строку` : 'без нагадувань після строку'}? Нагадування надходитимуть клієнтам з e-mail автоматично.`
      : 'Вимкнути автоматичні нагадування про оплату?',
  dunningSaved: 'Збережено: план нагадувань про оплату.',
  undoneDunning: 'Скасовано: план нагадувань повернувся до попереднього.',
  dunningOpen: 'Налаштування нагадувань',
  dunningPaused: (n: number) => `Нагадування призупинено для ${n} рах.`,
  // etap 9: MiSKA для бюро
  switchedCompany: (name: string) => `Перемкнено на компанію ${name}`,
  switchFailed: 'Не можу перемкнути на цю компанію – виберіть її в «Змінити компанію».',
  // etap 10: журнал дій, пам'ять, «питай перед зміною»
  logOpen: 'Журнал дій MiSKA',
  logTitle: 'Що зробила MiSKA (14 днів)',
  logClose: 'Назад до розмови',
  logEmpty: 'Поки нічого – тут буде кожна зміна, зроблена MiSKA, з кнопкою «Скасувати».',
  logUndo: 'Скасувати',
  logUndone: 'скасовано',
  logNoUndo: 'без скасування',
  logLocale: 'uk-UA',
  askFirstLabel: 'Питай перед кожною зміною',
  askFirstHint: 'MiSKA спершу спитає «Зробити…?», перш ніж поставити нагадування, ранковий огляд чи щось змінити.',
  memoryTitle: "MiSKA пам'ятає про вас",
  memoryEmpty: 'Нічого. Скажіть, напр., «запам\'ятай, що мені потрібні суми з ПДВ».',
  memoryForget: 'Забути',
  memorySaved: (t: string) => `Запам'ятовано: ${t}`,
  memoryForgot: (t: string) => `Забуто: ${t}`,
  askFirstSet: (on: boolean) => (on ? 'Увімкнено: питаю перед кожною зміною' : 'Вимкнено: питання перед кожною зміною'),
  pinned: 'Вікно MiSKA залишається відкритим під час переходу між екранами.',
  // етап 2: збереження / надсилання після підтвердження
  confirmEmail: (kind: 'invoice' | 'reminder' | 'demand', number: string, to: string) =>
    `Надіслати ${kind === 'reminder' ? 'нагадування про оплату рахунку' : kind === 'demand' ? 'вимогу про оплату рахунку' : 'рахунок'} ${number} на адресу ${to}?`,
  confirmPaid: (number: string, paid: boolean) => (paid ? `Позначити рахунок ${number} як оплачений?` : `Скасувати оплату рахунку ${number} (неоплачений)?`),
  confirmSendButton: 'Надіслати',
  confirmSaveButton: 'Зберегти',
  confirmCancelButton: 'Скасувати',
  confirmOpenButton: 'Відкрити рахунок',
  confirmVoiceHint: 'Можете також сказати або написати «так» чи «ні».',
  confirmSent: (kind: 'invoice' | 'reminder' | 'demand', number: string, to: string) =>
    `Надіслано: ${kind === 'reminder' ? 'нагадування' : kind === 'demand' ? 'вимогу про оплату' : 'рахунок'} ${number} на ${to}.`,
  confirmSaved: (number: string, paid: boolean) => (paid ? `Збережено: рахунок ${number} оплачений.` : `Збережено: рахунок ${number} неоплачений.`),
  confirmCancelled: 'Скасовано – нічого не надіслано і не змінено.',
  confirmFailed: (msg: string) => `Не вдалося: ${msg}`,
  confirmNoEmail: 'Надсилання листів у цій версії не налаштоване – надішліть рахунок з його екрана або з Пошти.',
  confirmDoneLabel: 'Готово.',
  confirmErrorLabel: 'Не вдалося – подробиці у відповіді нижче.',
}

/** Відповідь на кнопку підтвердження в розмові (після нормалізації). Розуміємо також російською і польською. */
export const CONFIRM_YES = ['так', 'так надішли', 'надішли', 'надсилай', 'підтверджую', 'збережи', 'ок', 'окей', 'добре', 'звісно', 'да', 'отправь', 'wyślij'].map(n)
export const CONFIRM_NO = ['ні', 'нет', 'скасуй', 'скасувати', 'не надсилай', 'не зберігай', 'стоп', 'залиш', 'nie', 'anuluj'].map(n)

/** Dopisek do instrukcji modelu, gdy odpowiedź będzie czytana na głos (tryb rozmowy). Instrukcje MiSKI są po polsku. */
export const VOICE_RULE =
  'TRYB ROZMOWY GŁOSOWEJ: odpowiedź zostanie przeczytana na głos po ukraińsku. Najwyżej 2 krótkie zdania (do ok. 35 słów), mówione, naturalne, po ukraińsku. Bez list, tabel, nagłówków, pogrubień, emotikon i adresów stron – zamiast linku otwórz ekran narzędziem otworz_ekran i powiedz „Відкриваю …”. Kwoty zaokrąglaj do pełnych hrywien, chyba że ktoś pyta o kopiejki.'

/** Reguła 12 instrukcji modelu: akcje asystentki. */
export const ACTIONS_RULE = `12. Jesteś też osobistą asystentką: masz narzędzia, które wykonują czynności w oknie tej osoby. otworz_ekran – otwiera ekran aplikacji z listy (gdy ktoś prosi „відкрий”, „покажи”, „перейди до”, albo gdy pokazanie ekranu najlepiej odpowiada na pytanie „де …”); okno MiSKI zostaje otwarte. kopiuj_do_schowka – kopiuje gotowy tekst (np. IBAN, ЄДРПОУ, РНОКПП, kwotę, treść), gdy ktoś prosi „скопіюй”. napisz_maila – przygotowuje szkic maila pod dyktando („напиши лист …”, „відповідай на цей лист, що …”) po ukraińsku, chyba że osoba dyktuje w innym języku; szkic otwiera się w Poczcie i osoba sama klika „Wyślij” – nigdy nie pisz, że mail został wysłany. Przepisz treść dyktowaną poprawnie (interpunkcja, wielkie litery, uprzejmy ton, forma „ви”), nie dodawaj faktów, kwot ani obietnic, których nie podyktowano. Adres odbiorcy wpisuj tylko, gdy padł albo jest w danych; inaczej zostaw pusty. Po użyciu narzędzia odpowiedz jednym krótkim zdaniem po ukraińsku, co zrobiłaś. Nie wymyślaj ekranów spoza listy narzędzia otworz_ekran.`

/** Przypomnienia MiSKi: strefa czasowa i format daty wersji. */
export const REMINDER_TZ = 'Europe/Kyiv'
export const REMINDER_LOCALE = 'uk-UA'

/** Reguła 13a instrukcji modelu: MiSKa jako księgowa – wyliczenia z danych i oficjalne źródła kraju. */
export const SOURCES_RULE =
  '13a. Księgowa: pytania o ПДВ, єдиний податок, ПДФО, ЄСВ i terminy licz z danych firmy (blok danych, narzędzia co_dzis, suma_zakupow) i w jednym zdaniu po ukraińsku podaj, z czego to wynika. Gdy opierasz się na przepisie, dodaj na końcu jeden link do oficjalnego źródła – TYLKO z tej listy, bez wymyślania podstron: https://tax.gov.ua (податки, ЄСВ, терміни), https://zakon.rada.gov.ua (закони), https://diia.gov.ua (послуги для бізнесу). Ostateczne kwoty potwierdza księgowa – mów to tylko przy decyzjach.'

/** Etap 5: ранковий огляд – модель складає короткий підсумок дня з плану й незвичних речей. */
export const BRIEF_PROMPT =
  'Ти MiSKA, асистентка-бухгалтерка. З даних нижче напиши РАНКОВИЙ ОГЛЯД українською: почни з «Доброго ранку!», далі 3–5 коротких рядків (кожен з «• »), найтерміновіше спершу (прострочене, сьогодні, завтра, цей тиждень), суми округлені до гривень, а наприкінці один рядок «Увага:» лише якщо є незвичні речі (дублі, незвична сума, новий рахунок одержувача). Без вступів, без markdown, крім «• », нічого не вигадуй – лише те, що є в даних (дані польською, переклади сама). Якщо нічого термінового: один рядок, що сьогодні спокійно.'

/** Etap 5b: побажання користувачів (правило 13b) і час від часу питання про потреби. */
export const FEEDBACK_RULE = `13b. Слухай потреби: коли людина каже, що їй чогось бракує, «було б добре, якби…», «знадобилося б…», «шкода, що не можна…», або описує проблему, яку програма не вирішує – одразу запиши це інструментом zapisz_sugestie (не питаючи згоди) і одним реченням скажи, що передала це команді MiSK. Для перевірки попереджень використовуй інструмент anomalie, а для ранкового огляду – poranny_brief.`
export const FEEDBACK_ASK = `13c. У ЦІЙ відповіді після відповіді на питання додай одне коротке, привітне питання, напр. «Чи є щось, чого вам бракує в програмі, або з чим я могла б ще допомогти?». Коли людина відповість – запиши це інструментом zapisz_sugestie з po_pytaniu = true.`

/** Etap 6: prognoza gotówki – waluta główna wersji (inne rachunki pomijane). */
export const CASH_CURRENCY = 'UAH'

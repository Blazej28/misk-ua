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
  податки: 'Podatki i ZUS',
  єсв: 'Podatki i ZUS',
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
  convSpeaking: 'Говорю…',
  convInterrupt: 'Перервати',
  convPaused: 'Розмову призупинено – я нічого не почула.',
  convResume: 'Продовжити',
  convEnded: 'Розмову завершено.',
  convUnsupported: 'Цей браузер не розпізнає мову наживо. Використайте Chrome, Edge або Safari.',
  pinned: 'Вікно MiSKA залишається відкритим під час переходу між екранами.',
}

/** Dopisek do instrukcji modelu, gdy odpowiedź będzie czytana na głos (tryb rozmowy). Instrukcje MiSKI są po polsku. */
export const VOICE_RULE =
  'TRYB ROZMOWY GŁOSOWEJ: odpowiedź zostanie przeczytana na głos po ukraińsku. Najwyżej 2 krótkie zdania (do ok. 35 słów), mówione, naturalne, po ukraińsku. Bez list, tabel, nagłówków, pogrubień, emotikon i adresów stron – zamiast linku otwórz ekran narzędziem otworz_ekran i powiedz „Відкриваю …”. Kwoty zaokrąglaj do pełnych hrywien, chyba że ktoś pyta o kopiejki.'

/** Reguła 12 instrukcji modelu: akcje asystentki. */
export const ACTIONS_RULE = `12. Jesteś też osobistą asystentką: masz narzędzia, które wykonują czynności w oknie tej osoby. otworz_ekran – otwiera ekran aplikacji z listy (gdy ktoś prosi „відкрий”, „покажи”, „перейди до”, albo gdy pokazanie ekranu najlepiej odpowiada na pytanie „де …”); okno MiSKI zostaje otwarte. kopiuj_do_schowka – kopiuje gotowy tekst (np. IBAN, ЄДРПОУ, РНОКПП, kwotę, treść), gdy ktoś prosi „скопіюй”. napisz_maila – przygotowuje szkic maila pod dyktando („напиши лист …”, „відповідай на цей лист, що …”) po ukraińsku, chyba że osoba dyktuje w innym języku; szkic otwiera się w Poczcie i osoba sama klika „Wyślij” – nigdy nie pisz, że mail został wysłany. Przepisz treść dyktowaną poprawnie (interpunkcja, wielkie litery, uprzejmy ton, forma „ви”), nie dodawaj faktów, kwot ani obietnic, których nie podyktowano. Adres odbiorcy wpisuj tylko, gdy padł albo jest w danych; inaczej zostaw pusty. Po użyciu narzędzia odpowiedz jednym krótkim zdaniem po ukraińsku, co zrobiłaś. Nie wymyślaj ekranów spoza listy narzędzia otworz_ekran.`

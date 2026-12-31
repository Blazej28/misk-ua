import { decodeText } from '@/lib/import/text'
import { readXlsxSheets } from '@/lib/import/xlsx'
import { ITEM_BY_KEY } from './checklist'

/**
 * Panel Bomba: rozpoznanie pliku ze starego biura po nazwie, rozszerzeniu i początku treści (bez AI).
 * Pliki XML ДПС (DECLAR), wyciągi MT940 i tabele (CSV, Excel) rozpoznajemy pewnie;
 * PDF i zdjęcia bez wyraźnej nazwy idą potem do AI (lib/przeniesienie/ai.ts).
 */

export interface Recognition {
  /** Co to jest (dla człowieka) */
  label: string
  /** Pozycja checklisty, do której plik pasuje (null – nie wiadomo) */
  itemKey: string | null
  /** Co z tym plikiem zrobić */
  action: string
  confident: boolean
}

export interface RecognizeInput {
  name: string
  mime?: string | null
  /** Początek treści pliku tekstowego (XML, CSV, MT940): kilka KB; dla PDF/zdjęć pusty */
  head?: string | null
}

/** Małe litery bez polskich znaków, separatory zamienione na spacje. */
export function plainName(s: string): string {
  return s
    .toLowerCase()
    .replace(/ł/g, 'l')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[_.\-–()]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

const ext = (name: string) => (name.includes('.') ? name.split('.').pop()!.toLowerCase() : '')

const r = (itemKey: string | null, label: string, action?: string, confident = true): Recognition => ({
  label,
  itemKey,
  action: action ?? defaultAction(itemKey),
  confident,
})

/** Domyślne „co zrobić” dla pozycji: gdzie w MiSK to wprowadzić. */
export function defaultAction(itemKey: string | null): string {
  const it = itemKey ? ITEM_BY_KEY[itemKey] : null
  if (!it)
    return 'Збережено в «Мої документи». Виберіть зі списку, чого він стосується, а MiSKA підкаже, де його використати.'
  return 'Збережено в «Мої документи» і позначено в переліку. Дані внесіть на екрані, який відкриває кнопка поруч.'
}

/**
 * XML звітності ДПС: корінь DECLAR, код форми в C_DOC + C_DOC_SUB (або в імені файлу), квитанції – окремий файл.
 * J02/F02 – ПДВ, J12/F12 – податкова накладна, J01/F01 – прибуток / єдиний податок / доходи, J05/F05 – об’єднана звітність.
 */
function fromXml(head: string): Recognition | null {
  const h = head.slice(0, 6000)
  if (/<DECLAR[\s>]/.test(h)) {
    const doc = /<C_DOC>\s*([JF]\d{2})\s*</.exec(h)?.[1] ?? ''
    const sub = /<C_DOC_SUB>\s*(\d{3})\s*</.exec(h)?.[1] ?? ''
    const code = doc + sub
    if (/^[JF]02/.test(code))
      return r(
        'jpk_v7',
        'Декларація з ПДВ (XML)',
        'Збережено. Перевірте від’ємне значення з останнього місяця та стан рахунку в СЕА.',
      )
    if (/^[JF]12/.test(code)) return r('jpk_v7', 'Податкова накладна або розрахунок коригування (XML)')
    if (/^[JF]05/.test(code)) return r('listy_plac', 'Об’єднана звітність з ЄСВ і ПДФО (XML)')
    if (/^J01/.test(code)) return r('cit_rok', 'Декларація юридичної особи (XML)')
    if (/^F01/.test(code)) return r('pit_rok', 'Декларація ФОП (XML)')
    if (/^S01/.test(code) || /<C_DOC>\s*S01/.test(h)) return r('sprawozdanie', 'Фінансова звітність (XML)')
    return r(null, `Звіт ДПС ${code}`.trim(), defaultAction(null), false)
  }
  if (/<Invoice[\s>]|<CrossIndustryInvoice/.test(h)) return r('faktury', 'Електронний рахунок XML (UBL)')
  return null
}

/** MT940 i podobne wyciągi tekstowe. */
function isMt940(head: string): boolean {
  return /:20:/.test(head) && /:25:/.test(head) && /:6[02][FM]:/.test(head)
}

/** Komórki wiersza CSV / arkusza (bez cudzysłowów i znaków # z eksportów banków). */
const cellsOf = (line: string) =>
  line
    .split(/[;\t|,]/)
    .map(c => c.replace(/^[\s"'#]+|[\s"']+$/g, ''))
    .filter(Boolean)

/** Wiersz z danymi (daty, kwoty, NIP-y): większość komórek ma cyfry. */
const isDataLine = (cells: string[]) => cells.filter(c => /\d/.test(c)).length * 2 >= cells.length

/**
 * Nagłówek tabeli: tytuły nad tabelą (jedna komórka) i pierwszy wiersz z nazwami kolumn (plus drugi wiersz
 * nagłówka, jeśli też nie ma danych). Wiersze z danymi pomijamy, żeby np. „Amortyzacja Sp. z o.o.” w liście
 * kontrahentów albo „umorzenie” w opisie przelewu nie zmieniały rozpoznania.
 */
export function headerText(head: string): string {
  const out: string[] = []
  let header = 0
  for (const line of head.slice(0, 8000).split(/\r?\n/).slice(0, 40)) {
    const cells = cellsOf(line)
    if (!cells.length) continue
    if (isDataLine(cells)) {
      if (header) break
      continue
    }
    out.push(cells.join(';'))
    if (cells.length >= 2 && ++header >= 2) break
  }
  return out.join('\n')
}

/** Nagłówki tabeli (CSV / pierwsze wiersze Excela). */
function fromHeaders(head: string): Recognition | null {
  const h = plainName(headerText(head))
  if (!h) return null
  if (
    /(дата операц|дата транзакц|дата провед|дата платеж|дата докум)/.test(h) &&
    /(сума|дебет|кредит)/.test(h) &&
    /(призначення|опис|картк|рахун)/.test(h)
  )
    return r('bank', 'Банківська виписка (таблиця)')
  if (/оборот|сальдо/.test(h) && /рахун/.test(h)) return r('zois_bo', 'Оборотно-сальдова відомість')
  if (/(код|номер|№) рахун/.test(h) && /наименув|назва/.test(h) && !/сума|єдрпоу|банк/.test(h))
    return r('plan_kont', 'План рахунків')
  if (/амортиз|знос|первісна вартість/.test(h)) return r('srodki_trwale', 'Облік основних засобів')
  if (/(до виплати|нараховано|пдфо|військовии збір)/.test(h) && /(піб|працівник|прізвище)/.test(h))
    return r('listy_plac', 'Зарплатна відомість')
  if (/(піб|прізвище)/.test(h) && /(посада|дата прииняття|рнокпп)/.test(h))
    return r('pracownicy', 'Перелік працівників')
  if (/(номер|№).{0,12}(рахун|накладн|докум|акта)/.test(h) && /(сума|пдв|всього)/.test(h))
    return r(
      'faktury',
      'Перелік рахунків (таблиця)',
      'Перенесіть рахунки: налаштування рахунків → імпорт з іншої програми – і завантажте той самий файл.',
    )
  if (/(єдрпоу|рнокпп|іпн|код)/.test(h) && /(назва|контрагент|наименув)/.test(h) && /(адрес|місто|телефон)/.test(h))
    return r(
      'kontrahenci',
      'Перелік контрагентів',
      'Перенесіть контрагентів: налаштування рахунків → імпорт з іншої програми.',
    )
  if (/ціна/.test(h) && /(одиниц|од\.? ?вим|уктзед|ставка)/.test(h))
    return r(
      'kontrahenci',
      'Прайс – товари та послуги',
      'Перенесіть прайс: налаштування рахунків → імпорт з іншої програми.',
    )
  if (/дохід|доход/.test(h) && /(витрат|дата|готівк)/.test(h)) return r('kpir', 'Облік доходів і витрат (таблиця)')
  if (
    /(data operacji|data ksiegowania|data transakcji|data rozliczenia|data waluty)/.test(h) &&
    /(kwota|obciazenia|uznania)/.test(h)
  )
    return r('bank', 'Банківська виписка (таблиця)')
  if (/obroty|saldo (wn|ma)|bo wn|salda/.test(h) && /konto|konta/.test(h))
    return r('zois_bo', 'Оборотно-сальдова відомість')
  if (/(numer|nr|symbol) konta/.test(h) && /nazwa konta/.test(h)) return r('plan_kont', 'План рахунків')
  if (
    /(^|[;\n])(konto|symbol konta|numer konta|nr konta)([;\n]|$)/.test(h) &&
    /(^|[;\n])nazwa( konta)?([;\n]|$)/.test(h) &&
    !/nip|kwota|adres|bank/.test(h)
  )
    return r('plan_kont', 'План рахунків')
  if (/umorzeni|amortyzac|stawka amort|kst|klasyfikacja srodkow/.test(h))
    return r('srodki_trwale', 'Облік основних засобів')
  if (/brutto/.test(h) && /(netto do wyplaty|do wyplaty|skladka emerytalna|zaliczka pit)/.test(h))
    return r('listy_plac', 'Зарплатна відомість')
  if (/pesel/.test(h) && /(stanowisko|data zatrudnienia|umowa)/.test(h)) return r('pracownicy', 'Перелік працівників')
  if (/(numer faktury|nr faktury|nr dokumentu)/.test(h) && /(netto|brutto|vat)/.test(h))
    return r(
      'faktury',
      'Перелік рахунків (таблиця)',
      'Перенесіть рахунки: налаштування рахунків → імпорт з іншої програми – і завантажте той самий файл.',
    )
  if (/nip/.test(h) && /(nazwa|kontrahent)/.test(h) && /(adres|miasto|ulica|kod pocztowy)/.test(h))
    return r(
      'kontrahenci',
      'Перелік контрагентів',
      'Перенесіть контрагентів: налаштування рахунків → імпорт з іншої програми.',
    )
  if (/(cena|cena netto)/.test(h) && /(jednostka|jm|pkwiu|stawka vat)/.test(h))
    return r(
      'kontrahenci',
      'Прайс – товари та послуги',
      'Перенесіть прайс: налаштування рахунків → імпорт з іншої програми.',
    )
  if (/przychod/.test(h) && /(koszt|zakup towarow|wynagrodzenia w gotowce|kolumna)/.test(h))
    return r('kpir', 'Облік доходів і витрат (таблиця)')
  return null
}

/** Słowa w nazwie pliku → pozycja; kolejność ma znaczenie (pierwsze trafienie wygrywa). */
const NAME_RULES: [RegExp, string, string][] = [
  [/акт (передач|приима|приимання)|протокол передач/, 'protokol', 'Акт передачі документів'],
  [/довірен|доверен|\bkep\b|(^| )кеп( |$)|сертифікат ключ/, 'pelnomocnictwa', 'Довіреність або КЕП'],
  [/страху|поліс|полис|каско|автоцивіл|осцпв/, 'polisy', 'Договір страхування (поліс)'],
  [/статут|учасник|засновник|установч|бенефіціар|структура власності/, 'dane_spolki', 'Документ товариства'],
  [/виписка з єдр|витяг|платника єдиного|свідоцтво фоп|реєстрац[а-я]* фоп/, 'dane_jdg', 'Виписка або витяг з реєстру'],
  [/фінансов[а-я]* звіт|баланс|звіт про фінансові|форма ?(1|2)( |$)/, 'sprawozdanie', 'Фінансова звітність'],
  [/оборотно|сальдо|(^| )осв( |$)/, 'zois_bo', 'Оборотно-сальдова відомість'],
  [/план рахунк|облікова політика/, 'plan_kont', 'План рахунків / облікова політика'],
  [/пдв|єрпн|податкова накладна|податкові накладні/, 'jpk_v7', 'ПДВ: декларація або податкова накладна'],
  [/прибут/, 'cit_rok', 'Декларація з податку на прибуток'],
  [/декларац/, 'pit_rok', 'Податкова декларація'],
  [/зарплат|заробітн|4дф|відомість нарах|розрахунково|об'єднан|об’єднан/, 'listy_plac', 'Зарплата та звітність'],
  [/(^| )єсв( |$)/, 'zus_ulgi', 'Документ щодо ЄСВ'],
  [/журнал операц|проводк|журнал ордер|головна книга/, 'ksiegi_rok', 'Проводки за рік'],
  [/книга облік|облік доход|доходи і витрати|книга доход/, 'kpir', 'Облік доходів і витрат'],
  [/інвентаризац|залишк/, 'remanent', 'Інвентаризація залишків'],
  [/основн[а-яі]* засоб|(^| )оз( |$)|амортиз|мшп/, 'srodki_trwale', 'Облік основних засобів'],
  [/лізинг|техпаспорт|подорожн|пробіг/, 'leasingi', 'Лізинг / транспорт'],
  [
    /трудов|наказ|особова|прииняття на роботу|(^| )цпх( |$)|працівник|медогляд|інструктаж/,
    'pracownicy',
    'Документи працівника',
  ],
  [/договір|договор|угода|контракт|оренд|додаткова угода|кредит|позик/, 'umowy_stale', 'Договір'],
  [/банківськ|виписка|рух коштів|\bmt ?940\b|privat|monobank|приват|монобанк/, 'bank', 'Банківська виписка'],
  [/контрагент|клієнти|постачальник/, 'kontrahenci', 'Перелік контрагентів'],
  [/праис|товари|послуги/, 'kontrahenci', 'Прайс'],
  [/рахун|інвоис|накладн|продаж|реалізац|(^| )акт( |$)/, 'faktury', 'Рахунки, акти, накладні'],
]

export function recognizeByName(name: string): Recognition | null {
  const n = plainName(name.replace(/\.[a-z0-9]{2,5}$/i, ''))
  for (const [re, key, label] of NAME_RULES) if (re.test(n)) return r(key, label)
  return null
}

/** Rozpoznanie bez AI. confident = false: warto zapytać AI (PDF / zdjęcie) albo człowieka. */
export function recognizeFile(input: RecognizeInput): Recognition {
  const e = ext(input.name)
  const head = input.head ?? ''
  const isXml = e === 'xml' || /^\s*(<\?xml|<)/.test(head.slice(0, 200))
  if (isXml && head) {
    const x = fromXml(head)
    if (x) return x
  }
  if (['sta', 'mt940', 'mt9', '940'].includes(e) || (head && isMt940(head)))
    return r(
      'bank',
      'Банківська виписка MT940',
      'Завантажте цей файл у розділі банківських виписок – MiSK зіставить оплати з рахунками.',
    )
  const byName = recognizeByName(input.name)
  if (['csv', 'txt', 'xlsx', 'xls'].includes(e) && head) {
    const t = fromHeaders(head)
    if (t) return t
  }
  if (byName) return byName
  if (isXml) return r(null, 'Файл XML', defaultAction(null), false)
  if (['csv', 'xlsx', 'xls'].includes(e)) return r(null, 'Таблиця (Excel / CSV)', defaultAction(null), false)
  if (['zip', 'rar', '7z'].includes(e))
    return r(null, 'Архів (ZIP)', 'Розпакуйте архів і додайте файли з нього – тоді кожен розпізнаю окремо.', true)
  return r(null, 'Документ', defaultAction(null), false)
}

const TEXT_EXT = ['xml', 'csv', 'txt', 'sta', 'mt940', 'mt9', '940', 'kdu', 'exp', 'pli', 'prn']
const BINARY_EXT = [
  'pdf',
  'jpg',
  'jpeg',
  'png',
  'webp',
  'heic',
  'gif',
  'zip',
  'rar',
  '7z',
  'doc',
  'docx',
  'xls',
  'ods',
  'odt',
]

/** Plik tekstowy bez znanego rozszerzenia (np. wyciąg MT940 jako .exp, plik bez rozszerzenia): brak bajtów 0. */
function looksLikeText(bytes: Uint8Array): boolean {
  const n = Math.min(bytes.length, 4096)
  if (!n) return false
  for (let i = 0; i < n; i++) if (bytes[i] === 0) return false
  return true
}

/**
 * Początek treści pliku do rozpoznania: tekst (XML, CSV, MT940 – także UTF-16 i pliki tekstowe z innym
 * rozszerzeniem) albo pierwsze wiersze każdego arkusza Excela (tytuł nad tabelą bywa w kilku wierszach,
 * dane bywają w drugiej zakładce).
 */
export function fileHead(name: string, bytes: Uint8Array): string | null {
  const e = ext(name)
  const slice = bytes.slice(0, 64 * 1024)
  try {
    if (e === 'xlsx') {
      return readXlsxSheets(bytes)
        .map(s =>
          s.rows
            .slice(0, 25)
            .map(row => row.map(c => String(c ?? '')).join(';'))
            .join('\n'),
        )
        .filter(Boolean)
        .join('\n\n')
    }
    // UTF-16 z BOM (niektóre programy na Windows tak zapisują XML i CSV)
    if (slice[0] === 0xff && slice[1] === 0xfe) return new TextDecoder('utf-16le').decode(slice)
    if (slice[0] === 0xfe && slice[1] === 0xff) return new TextDecoder('utf-16be').decode(slice)
    if (TEXT_EXT.includes(e) || (!BINARY_EXT.includes(e) && looksLikeText(slice))) return decodeText(slice)
  } catch {
    return null
  }
  return null
}

/** Код платника (ЄДРПОУ або РНОКПП) із файлу звітності ДПС: поле TIN у шапці DECLAR. */
export function fileTaxpayerNip(head: string | null | undefined): string | null {
  if (!head) return null
  const h = head.slice(0, 20_000)
  if (!/<DECLAR[\s>]/.test(h)) return null
  const code = /<TIN>\s*(\d{8}|\d{10})\s*</.exec(h)?.[1]
  return code ?? null
}

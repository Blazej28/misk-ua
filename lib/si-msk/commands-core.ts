import { AT } from '@/lib/absences/texts'
import { NOTICE_TEXTS } from '@/lib/purchases/notice-texts'
import { IS as INSPECTION_IS } from '@/lib/inspections/texts'

const INSPECTION_HELP = INSPECTION_IS.miskaHelp
/**
 * Polecenia, które MiSKa wykonuje sama (czat w aplikacji i WhatsApp) – część bez bazy, do testów.
 * Rozpoznanie działa na tekście znormalizowanym: małe litery, bez polskich znaków (ł → l).
 */

/** Pytanie „jak / gdzie / dlaczego…” to prośba o instrukcję, a nie polecenie do wykonania. */
const HOW_TO = /^(jak|gdzie|dlaczego|czemu|kiedy|czy da sie|czy mozna|w jaki sposob|co zrobic)\b/

const KSEF_VERB =
  /\b(pobierz\w*|pobrac|pobier\w*|sciagnij\w*|sciagnac|sciagnie\w*|zaciagnij\w*|zaciagnac|odswiez\w*|zaimportuj\w*|zaimportowac|importuj\w*|zsynchronizuj\w*|synchronizuj\w*|aktualizuj\w*|zaktualizuj\w*)\b/

/** „Pobierz faktury z KSeF”, „możesz ściągnąć najnowsze fv z ksef?”, „odśwież KSeF”. */
export function isKsefFetchCommand(normalized: string): boolean {
  const t = normalized.trim()
  if (!/\bksef\w*\b/.test(t) || HOW_TO.test(t)) return false
  return KSEF_VERB.test(t)
}

/**
 * „Cofnij jedną stronę”, „wróć”, „wstecz”, „wróć do poprzedniego ekranu” – powrót do poprzedniej strony.
 * Samo „cofnij” / „cofnij ostatnie” to cofnięcie zmiany z dziennika działań, nie strony.
 */
export function isBackCommand(normalized: string): boolean {
  const t = normalized
    .trim()
    .replace(/[.!?]+$/, '')
    .replace(/^(prosze|mozesz|czy mozesz|miska)\s+/, '')
    .replace(/\s+(prosze|mi)$/, '')
  if (/^(wroc|wstecz|cofnij sie|wroc sie|cofnij sie o (jedna )?strone)$/.test(t)) return true
  return /^(cofnij|wroc|przejdz|idz|cofnij sie)( (o|na|do))?( jedna| jeden| poprzedni\w*)? (stron\w*|ekran\w*|krok)( (wstecz|wczesniej|do tylu))?$/.test(
    t,
  )
}

/** „pomoc”, „co umiesz?” – lista poleceń. */
export function isHelpCommand(normalized: string): boolean {
  return /^(допомога|довідка|меню|команди|pomoc|help|що (ти )?(вмієш|можеш)( для мене)?( зробити)?( для мене)?|які (в тебе |маєш )?команди|co umiesz( zrobic)?)\s*\??$/.test(
    normalized.trim(),
  )
}

export function pluralFaktur(n: number): string {
  if (n === 1) return 'fakturę'
  const d = n % 10
  const dd = n % 100
  return d >= 2 && d <= 4 && (dd < 12 || dd > 14) ? 'faktury' : 'faktur'
}

/** „1 nową fakturę”, „3 nowe faktury”, „5 nowych faktur”. */
export function newInvoices(n: number): string {
  const f = pluralFaktur(n)
  return `${n} ${f === 'fakturę' ? 'nową' : f === 'faktury' ? 'nowe' : 'nowych'} ${f}`
}

export interface KsefFetchResult {
  status: 'ok' | 'partial' | 'error' | 'skipped'
  fetched: number
  created: number
  message?: string
  rateLimited?: boolean
  retryAfter?: number
  noPermission?: boolean
  noConnection?: boolean
  resumeFrom?: string
}

/** Odpowiedź MiSKi po pobraniu z KSeF. */
export function ksefFetchReply(
  r: KsefFetchResult,
  t: { appUrl: string; noConnection: string; noPermission: string },
): string {
  const link = `${t.appUrl}/ksef`
  if (r.noPermission) return t.noPermission
  if (r.noConnection) return `${t.noConnection}\n${t.appUrl}/integrations/ksef`
  if (r.rateLimited) {
    const min = Math.max(1, Math.ceil((r.retryAfter ?? 60) / 60))
    return `KSeF chwilowo ogranicza liczbę zapytań. Spróbuj ponownie za ok. ${min} min albo kliknij „Pobierz ostatnie” na ekranie KSeF: ${link}`
  }
  if (r.status === 'error' || (r.status === 'skipped' && !r.created)) {
    const why = r.message ? `: ${r.message}` : ''
    return `Nie udało się pobrać faktur z KSeF${why}. Spróbuj ponownie za chwilę albo kliknij „Pobierz ostatnie” na ekranie KSeF: ${link}`
  }
  const more = r.resumeFrom
    ? '\nNie zdążyłam pobrać wszystkiego naraz – napisz jeszcze raz „pobierz faktury z KSeF”, a dokończę.'
    : ''
  if (!r.created)
    return `Sprawdziłam KSeF: nie ma nowych faktur od ostatniego pobrania${r.fetched ? ` (sprawdzone: ${r.fetched})` : ''}. Wszystko, co jest w KSeF, jest już w aplikacji.${more}`
  return `✅ Pobrałam z KSeF ${newInvoices(r.created)}. Są już w Faktury → Sprzedaż / Zakupy i na ekranie KSeF: ${link}\nPozycje faktur i kategorie uzupełnią się w ciągu kilku minut.${more}`
}

/** Lista poleceń w czacie MiSKi w aplikacji (odpowiedź na „pomoc” / „co umiesz”). */
export function panelHelpText(): string {
  return [
    'Окрім відповідей на запитання, я можу одразу зробити в застосунку:',
    '• **Відкрити екран** – напр. «відкрий Закупівлі», «перейди до Пошти», «покажи екран Рахунки фірми»; вікно MiSKA залишиться відкритим.',
    '• **Скопіювати** – напр. «скопіюй IBAN фірми» (потім Ctrl+V).',
    '• **Написати лист під диктування** – напр. «напиши лист на ivan@firma.ua, що зустріч переносимо на п’ятницю»; чернетка відкриється в Пошті, «Надіслати» натискаєте самі.',
    '• **Показати рахунок або контрагента** – напр. «покажи рахунок 12/2026», «яка пошта у ТОВ Альфа», «надішли нагадування про оплату рахунку 12/2026»; надсилання й «оплачено» лише після вашого «Надіслати» або «так».',
    '• **Розмовляти голосом** – навушники вгорі вікна: ви говорите, я відповідаю голосом і далі слухаю («кінець» завершує розмову).',
    '• **Вікно поверх інших** – значок «картинка в картинці» вгорі вікна (Chrome, Edge на комп’ютері): MiSKA в маленькому вікні над іншими програмами; у розмові можете мене перебити, просто почніть говорити.',
    '• **Що сьогодні і нагадування** – «що сьогодні?» (строки, прострочені рахунки, закупівлі до оплати), «нагадай мені в п’ятницю о 10 …»; нагадування прийде сповіщенням, «Скасувати дію» його скасує.',
    '• **Голос або текст** – перемикач «Голос / Текст» унизу вікна: у режимі «Текст» ви лише пишете й читаєте.',
    '• **Ранковий огляд і попередження** – «увімкни ранковий огляд о 7», «щось не сходиться?» (дублі рахунків, незвичні суми, новий рахунок одержувача).',
    '• **Ваші ідеї** – скажіть, чого бракує («було б добре…»), і я передам це команді MiSK.',
    '• **Прогноз грошей** – «скільки в мене буде грошей через місяць?», «чи вистачить на ЄСВ?» (30/60/90 днів).',
    '• **Стягнення боргів** – «хто мені винен?», «налаштуй нагадування про оплату», «не нагадуй Коваленку».',
    '• **Бюро** (бухгалтер) – «що в клієнтів?», «який клієнт чекає?», «перейди до клієнта X».',
    "• **Журнал і пам'ять** – «що ти сьогодні зробила?», «скасуй останнє», «запам'ятай, що …», «питай мене перед кожною зміною».",
    '• **Додати документ** – додайте файл скріпкою (фото, PDF, XML, Excel, Word): я його прочитаю і збережу в «Мої документи» (рахунки – також у Рахунки-фактури).',
    '• **Підготувати пропозицію** – скріпка із запитом клієнта або «przygotuj ofertę: <текст запиту>».',
    '• **Підготувати чернетку рахунку** – напр. «виставити рахунок для <покупець, ЄДРПОУ> на 1000 грн за <послуга>».',
    NOTICE_TEXTS.panelHelp,
    INSPECTION_IS.miskaHelp,
    '• **Додати витрату до проєкту** – напр. «додай витрату 450 грн до проєкту Ремонт за фарбу».',
    AT.panelHelpLine,
    '• **Підготувати трудовий договір** (право Кадри) – напр. «підготуй трудовий договір для Івана Петренка з 1.01, посада комірник, оклад 18000 грн, повний робочий день» або «цивільно-правовий договір … ставка за годину 150 грн»; допитаю про відсутні дані, проєкт затверджуєте в Кадри → Договори. «додаткова угода для … : оклад 20000 грн з 1.02» – проєкт угоди. Скан підписаного договору: скріпка + примітка «підписаний договір».',
    '• **Написати бухгалтеру** – почніть з «бухгалтеру:», повідомлення потрапить у Повідомлення.',
    '• **Показати податки до сплати** – напр. «ПДВ», «ЄСВ».',
    '• **Зробити щось із вкладеннями листа** (відкритий лист у Пошті) – напр. «що робити з цими вкладеннями?», «додай вкладення до поліса», «друге вкладення до картки працівника», «передай вкладення колезі», «збережи вкладення».',
  ].join('\n')
}

/**
 * Polecenia MiSKi dla otwartego maila w Poczcie (załączniki): „co mam zrobić z tymi załącznikami”, „dodaj załącznik do polisy”,
 * „zapisz drugi załącznik”, „przekaż załączniki do Ani”. Zwraca akcję okna „Co z tym zrobić?” i które załączniki (1 = pierwszy).
 */
export type MailCommandAction =
  | 'analyze'
  | 'save'
  | 'purchase'
  | 'invoice'
  | 'protocol'
  | 'policy'
  | 'worker'
  | 'contract'
  | 'project'
  | 'coworker'
  | 'mail'
  | 'sign'
  | 'tax'

export function mailCommandFor(normalized: string): { action: MailCommandAction; which: 'all' | number[] } | null {
  const t = ` ${normalized.replace(/[«»„“”"'?!.,:;]/g, ' ').replace(/\s+/g, ' ')} `
  if (!/вкладен|zalacznik|(^| )(цеи|ці|ци) (файл|документ)|з (цього )?листа|з цим листом|з цим файлом/.test(t))
    return null
  const rules: [RegExp, MailCommandAction][] = [
    [/підпиш|підпис|печатк|pieczat|podpisz/, 'sign'],
    [/поліс|страхув|polis|ubezpiecz/, 'policy'],
    [/картк[^ ]* працівник|картотек|до кадр|kartotek/, 'worker'],
    [/протокол|(^| )акт( |$)|protokol/, 'protocol'],
    [/(випиши|виписати|створи|зроби|підготуи|wystaw)[^ ]* (рахун|фактур|faktur)/, 'invoice'],
    [/до (витрат|закуп)|do zakup|do koszt/, 'purchase'],
    [/до прое[кк]т|до проєкт|до будів|do projekt/, 'project'],
    [/до договор|до папк|do umow|do teczk/, 'contract'],
    [/перешли|переслати|пересла[^ ]* (далі|поштою)|forward|przeslij dalej/, 'mail'],
    [
      /(переда|надішли|надіслати|відправ|покажи|przekaz|wyslij)[^ ]* (це |їх |іх )?(до |для )?(колез|колег|співробітник|бухгалтер|керівник|[а-яіє]{3,}|[a-z]{3,})/,
      'coworker',
    ],
    [/податк|єсв|(^| )дпс( |$)|\bzus\b/, 'tax'],
    [
      /що (мені |треба |можна )?(з (цим|ними|цими)|робити|зробити)|проаналізуи|розпізнаи|перевір|що це|co (mam )?zrobic|przeanalizuj/,
      'analyze',
    ],
    [/збережи|зберегти|до (моїх |моіх |мо[иі]х )?документ|zapisz/, 'save'],
  ]
  const hit = rules.find(([re]) => re.test(t))
  const action: MailCommandAction = hit ? hit[1] : 'analyze'
  const ord: [RegExp, number][] = [
    [/(перш\S*|pierwsz\S*|1\.?)\s+(вкладен|файл|документ|zalacznik)/, 1],
    [/(друг\S*|drug\S*|2\.?)\s+(вкладен|файл|документ|zalacznik)/, 2],
    [/(трет\S*|trzec\S*|3\.?)\s+(вкладен|файл|документ|zalacznik)/, 3],
    [/(четверт\S*|czwart\S*|4\.?)\s+(вкладен|файл|документ|zalacznik)/, 4],
    [/(п.ят\S*|piat\S*|5\.?)\s+(вкладен|файл|документ|zalacznik)/, 5],
    [/(останн\S*|ostatni\S*)\s+(вкладен|файл|документ|zalacznik)/, -1],
  ]
  const which = ord.filter(([re]) => re.test(t)).map(([, n]) => n)
  return { action, which: which.length ? which : 'all' }
}

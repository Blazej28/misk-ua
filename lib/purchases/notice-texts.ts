import { APP_LOCALE, APP_TIME_ZONE } from '@/lib/country'

/**
 * Zapowiedzi zakupów – wersja PL: słowa rozpoznające zapowiedź, język polecenia dla AI, waluta i wszystkie teksty
 * (WhatsApp, czat MiSKi, ekrany). Jedyny plik zapowiedzi różny w PL, SK i UA (notice-core.ts i notices.ts są wspólne).
 * Wzorce działają na tekście po normalizacji routera (małe litery, bez polskich znaków).
 */

export const NOTICE_LOCALE = {
  currency: 'UAH',
  currencyLabel: 'грн',
  numberLocale: 'uk-UA',
  timeZone: APP_TIME_ZONE,
  /** „byłem w Bricomanie”, „zrobiłem zakupy”, „zakupy w Castoramie za…”, „kupiłem…”, „wydałem…” */
  detect:
    /(?:^|\s)(?:був|була|були|виходжу|вииш\S*|повертаюсь|повертаюся)(?:\s+\S+){0,4}\s+(?:у|в|із|з)\s|(?:^|\s)(?:купив|купила|купили|закупив|закупила|закупили|витратив|витратила|витратили|придбав|придбала|придбали)\S*|(?:^|\s)(?:покупк|закупівл|закупк)\S*\s+(?:\S+\s+)?(?:у|в|на|за)\s/,
  /** Pytania („ile wydałem w Bricomanie?”) to nie zapowiedź */
  question: /\?|^(?:скільки|чи|коли|де|як|що|покажи|перевір)(?:\s|$)/,
  /** Sklep po „w/we” w oryginalnym tekście („byłem w Bricomanie”, „zakupy w Leroy Merlin”) */
  sellerAfter: /(?:^|\s)(?:у|в|із|з)\s+(\p{Lu}[\p{L}\d&'.-]*(?:\s+\p{Lu}[\p{L}\d&'.-]*)?)/u,
  /** „368 zł 49 groszy” → 368,49 (tekst po normalizacji) */
  cents: /(\d{1,3}(?:[  ]\d{3})*|\d+)\s*(?:грн\S*|гривен\S*|гривн\S*|₴)\s*(?:і\s+)?(\d{1,2})\s*(?:коп\S*)/g,
  aiLanguage: 'українська',
  aiExample:
    '«Був в Епіцентрі, покупки на 3 684,90 грн на об\'єкт Коваленка, проєкт ванна. Пачка дюбелів приблизно на 950 грн на об\'єкт Шевченка» → {"seller":"Епіцентр","gross":3684.90,"date":"<сьогодні>","project":"<id проєкту Ванна Коваленко>","project_text":"об\'єкт Коваленка, ванна","splits":[{"item":"дюбелі","amount":950,"project":"<id проєкту Шевченко>","project_text":"об\'єкт Шевченка"}]}',
}

const money = (v: number) => `${v.toLocaleString('uk-UA', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} грн`
const day = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString('uk-UA')

/** Odpowiedzi na WhatsAppie i w czacie MiSKi */
export const NOTICE_TEXTS = {
  saved: (o: {
    seller: string | null
    gross: number
    date: string
    project: string | null
    projectText: string | null
    splits: { item: string; amount: number | null; project: string | null; projectText: string | null }[]
  }) => {
    const lines = [
      `🧾 Записала повідомлення про закупівлю: ${o.seller ?? 'магазин не розпізнано'}, ${money(o.gross)}, ${day(o.date)}.`,
      `• Проєкт: ${o.project ? `«${o.project}»` : o.projectText ? `проєкт «${o.projectText}» не знайдено – бухгалтерія призначить його при рахунку` : 'не вказано – бухгалтерія призначить його при рахунку'}`,
    ]
    for (const s of o.splits) {
      lines.push(
        `• ${s.item}${s.amount != null ? ` (бл. ${money(s.amount)})` : ''} → ${s.project ? `«${s.project}»` : s.projectText ? `«${s.projectText}» (проєкт не знайдено)` : 'інший проєкт'}`,
      )
    }
    lines.push(
      '',
      'Коли прийде рахунок (e-mail, фото чи імпорт), я сама опишу його за цим повідомленням. Нічого робити не треба.',
    )
    return lines.join('\n')
  },
  missingAmount:
    "Я не почула суму покупок. Повторіть, напр. «був в Епіцентрі, покупки на 3 684,90 грн на об'єкт Коваленка».",
  noCompany: 'Не знаю, якої фірми стосуються покупки. Напишіть назву фірми або виберіть її в застосунку.',
  error: 'Не вдалося зберегти повідомлення про закупівлю. Спробуйте ще раз за хвилину.',
  alreadyMatched: (invoice: string) => ` Рахунок уже є в Закупівлях (${invoice}) – я одразу його описала.`,
  suggestedNow: ' Схожий рахунок уже є в Закупівлях – бухгалтерія підтвердить, чи це він.',
  /** Dopisek w uwagach faktury */
  invoiceNote: (o: { person: string | null; date: string; transcript: string; channel: string }) =>
    `Повідомлення про закупівлю: ${o.person ?? 'працівник'}, ${day(o.date)} (${o.channel === 'app' ? 'чат MiSKA' : 'WhatsApp'}): «${o.transcript.slice(0, 400)}»`,
  reminderTitle: (n: number) =>
    n === 1 ? 'Немає рахунку до повідомлення про закупівлю' : `Немає рахунків до ${n} повідомлень про закупівлі`,
  reminderBody: (items: string[]) =>
    `Уже 14 днів немає рахунку: ${items.join('; ')}. Попросіть рахунок у магазині або скасуйте повідомлення в «Рахунки → Закупівлі».`,
  errors: {
    notSuggested: 'Це повідомлення не чекає на підтвердження',
    invoiceNotFound: 'Рахунок не знайдено',
    describeFailed: 'Не вдалося описати рахунок',
    notLinked: "Це повідомлення не пов'язане з рахунком",
    notFound: 'Повідомлення не знайдено',
    unknown: 'Невідома операція',
  },
  panelHelp:
    "• **Повідомити про закупівлю** (після виходу з магазину) – напр. «був в Епіцентрі, покупки на 3 684,90 грн на об'єкт Коваленка, дюбелі приблизно на 950 грн на об'єкт Шевченка»; рахунок опишеться сам, коли прийде.",
}

/** Teksty ekranów (Faktury → Zakupy, karta faktury) */
export const NOTICE_UI = {
  money,
  day,
  cardTitle: 'Повідомлення про закупівлі',
  cardHint:
    'Працівники повідомляють про покупки голосовим або текстом одразу після виходу з магазину. Коли прийде рахунок, він опишеться сам (проєкт і розподіл).',
  refresh: 'Шукати рахунки зараз',
  refreshed: (n: number) => (n ? `Пов'язано з рахунками: ${n}` : 'Відповідних рахунків поки немає'),
  pending: 'чекає на рахунок',
  suggested: 'на підтвердження',
  overdue: (d: number) => `немає рахунку ${d} дн.`,
  cancel: 'Скасувати повідомлення',
  cancelled: 'Повідомлення скасовано',
  showTranscript: 'Текст',
  from: (who: string | null, channel: string) =>
    `${who ?? 'працівник'} · ${channel === 'app' ? 'чат MiSKA' : 'WhatsApp'}`,
  noProject: 'без проєкту',
  splitTo: (item: string, amount: string | null, project: string) =>
    `${item}${amount ? ` (${amount})` : ''} → ${project}`,
  openInvoice: 'Рахунок',
  // karta faktury i „Do opisu”
  autoTitle: 'Описано з повідомлення про закупівлю',
  autoBody: (who: string | null, date: string) =>
    `Проєкт і опис узято з повідомлення, яке ${who ?? 'працівник'} надіслав(ла) ${day(date)}.`,
  confirmedTitle: 'Описано з повідомлення про закупівлю (підтверджено)',
  suggestTitle: 'Відповідає повідомленню про закупівлю',
  suggestBody: (o: { who: string | null; date: string; seller: string | null; amount: string }) =>
    `${o.who ?? 'Працівник'} повідомив(ла) ${day(o.date)}: ${o.seller ?? 'покупка'} ${o.amount}. Зіставлення не певне – перевірте й підтвердьте.`,
  why: 'Що не збігається:',
  reasons: {
    seller: 'продавець має іншу назву, ніж у повідомленні',
    amount: 'сума відрізняється від повідомлення',
    date: 'дата рахунку далеко від дня покупки',
    split: 'у позиціях рахунку не знайшла того, що мало піти на інший проєкт – перевірте розподіл',
    project: 'у повідомленні не розпізнано проєкт',
    many: 'є кілька схожих повідомлень або рахунків',
  } as Record<string, string>,
  confirm: 'Так, це він',
  reject: 'Це не він',
  undo: 'Скасувати',
  confirmedToast: 'Рахунок описано за повідомленням',
  rejectedToast: 'Повідомлення повернулося до списку – чекатиме інший рахунок',
  undoneToast: 'Опис із повідомлення скасовано',
  splitLabel: 'Розподіл:',
  queueHint: (who: string | null, seller: string | null, amount: string) =>
    `повідомлення: ${who ?? 'працівник'} – ${seller ?? 'покупка'} ${amount}`,
  error: 'Не вдалося зберегти',
}

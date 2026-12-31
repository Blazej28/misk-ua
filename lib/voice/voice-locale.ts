import { APP_LOCALE, APP_TIME_ZONE } from '@/lib/country'
import type { VoiceLocale } from './voice-core'
/**
 * Wersja UA: transkrypcja po ukraińsku, słowa poleceń głosowych (ukraińskie i polskie) i teksty odpowiedzi po ukraińsku.
 * Jedyny plik wiadomości głosowych różny w PL, SK i UA (voice-core.ts jest wspólny).
 * Wzorce intencji działają na tekście po normalizeText z routera: małe litery, bez znaków diakrytycznych
 * (й → и, ї → і), dlatego w słowach jest „и”/„і”. Bez \b – w JS bez flagi u nie działa przy cyrylicy.
 */
const END = String.raw`(?=$|[\s,.!?:;])`

/**
 * Wersja PL: język transkrypcji, słowa poleceń głosowych i teksty odpowiedzi.
 * Jedyny plik wiadomości głosowych różny w PL, SK i UA (voice-core.ts jest wspólny).
 * Wzorce intencji działają na tekście po normalizeText z routera (małe litery, bez polskich znaków).
 */
export const VOICE_LOCALE: VoiceLocale = {
  lang: 'uk',
  bcp47: 'uk-UA',
  transcribePrompt:
    'Дослівно перепиши це голосове повідомлення (зазвичай українською, іноді російською або польською). Поверни лише переписаний текст, з розділовими знаками, без коментарів і без перекладу. Числа, суми, дати, коди ЄДРПОУ і РНОКПП та номери документів пиши цифрами. Слово або фрагмент, який неможливо розібрати, заміни на [?]. Якщо в записі немає мови, поверни [тиша].',
  silence: /^\[?(тиша|немає мови|нерозбірливо|cisza|no speech)\]?\.?$/i,
  currency: 'UAH',
  currencyWords: String.raw`грн|гривень|гривні|гривня|гривнi|uah|₴|zl|pln|злотих|eur|euro|євро|€|usd|долар\S*|\$`,
  numberLocale: 'uk-UA',
  timeZone: APP_TIME_ZONE,
  idNumbers: [
    { label: 'ІПН ПДВ', digits: 12 },
    { label: 'РНОКПП', digits: 10 },
    { label: 'ЄДРПОУ', digits: 8 },
  ],
  intents: {
    invoice: new RegExp(
      String.raw`(?:^|\s)(?:вистав|підготу|зроби|створи|сформу|оформи|wystaw)\S*[^.?\n]{0,40}(?:рахун|інвоис|фактур|faktur)`,
    ),
    projectCost:
      /(?:^|\s)(?:дода|запиши|внеси|допиши|dodaj|dopisz)\S*(?=[^?\n]*(?:витрат|кошт|koszt|wydat))(?=[^?\n]*(?:про[еє]кт|projek))/,
    contract: /(?:^|\s)(?:підготу|склади|зроби|створи|сформу|напиши|przygotuj)\S*[^.?\n]{0,30}(?:догов|угод|umow)/,
    accountant:
      /^(?:\S+\s+){0,4}(?:запита|спита|переда|перешли|надішли|скажи|напиши|попроси|zapytaj|przekaz)\S*\s+(?:\S+\s+){0,2}(?:бухгалтер|ksiegow)|^питання (?:до |для )?бухгалтер/,
  },
  contractorBefore: /для|від|на користь|контрагент(?:а)?|покупц[яюі]|постачальник(?:а)?|dla|od/,
  projectWord: /про[еє]кт|projek/,
  costTitleBefore: /за|на/,
  yes: new RegExp(
    String.raw`^(?:так|ок|окей|ok|okay|підтверджую|згода|згоден|згодна|виконуи|добре|вірно|правильно|tak)${END}`,
  ),
  no: new RegExp(String.raw`^(?:ні|нi|нет|скасуи|скасувати|стоп|відміна|не треба|не виконуи|nie|anuluj)${END}`),
  labels: {
    amount: 'Сума',
    id_number: 'Код',
    document_number: 'Номер документа',
    personal: 'Персональні дані',
    contractor: 'Контрагент',
    unclear: 'Нерозбірливий фрагмент',
    iban: 'Номер рахунку (IBAN)',
    email: 'E-mail',
    phone: 'Телефон',
  },
  texts: {
    failed:
      'Не вдалося розібрати голосове повідомлення. Спробуйте записати його ще раз або напишіть текстом. Можна також написати «передай бухгалтеру» – я передам бухгалтеру сам запис.',
    header: '🎤 Я зрозуміла так:',
    check: 'Перевірте, перш ніж я це зроблю:',
    company: 'Компанія:',
    pickCompany: list => `Якої компанії це стосується? Надішліть номер:\n${list}\n(ТАК = перша зі списку)`,
    footer: 'Напишіть ТАК, щоб виконати, НІ, щоб скасувати, або надішліть виправлену команду (текстом чи голосом).',
    cancelled: 'Скасовано – нічого не збережено.',
    forwardedVoice: company =>
      `✉️ Передала бухгалтеру (${company}) запис і його розшифровку. Відповідь прийде сюди і буде також у застосунку в розділі «Повідомлення».`,
    nothingToForward:
      'Не бачу останнього запису для передачі. Запишіть голосове повідомлення або напишіть «бухгалтеру: …».',
    projectCostAdded: (amount, project, title) =>
      `✅ Додала витрату ${amount} до проєкту «${project}»: ${title}. Її видно в «Рахунки → Проєкти → ${project}» (розділ витрат).`,
    projectCostMissingAmount:
      'Я не почула суму. Назвіть її ще раз, напр. «додай витрату 450 грн до проєкту Ремонт за фарбу».',
    projectCostNoProject: names => `Не знаю, до якого проєкту додати витрату. Назвіть проєкт, напр.: ${names}.`,
    projectCostNoProjects: 'У цій компанії ще немає проєктів. Додати їх можна в «Рахунки → Проєкти → Новий проєкт».',
    projectCostForbidden: 'Додавання витрат до проєктів потребує доступу до рахунків і увімкненого модуля «Проєкти».',
    projectCostError: 'Не вдалося зберегти витрату. Спробуйте ще раз за хвилину або додайте її на сторінці проєкту.',
    voiceFromWhatsApp: '🎤 Голосове повідомлення (WhatsApp)',
    voiceFromPanel: '🎤 Голосове повідомлення (застосунок)',
    transcriptLabel: 'Розшифровка',
    listenLabel: 'Прослухати запис',
    noteLabel: 'Примітка',
    threadPrefix: 'Голосові повідомлення',
    panelCheck: '🎤 Я переписала запис у поле питання. Перевірте, перш ніж надіслати:',
    otherCompany: name =>
      `У записі згадано компанію «${name}», а в застосунку вибрана інша. Якщо йдеться про «${name}», перемкніть компанію у верхній панелі.`,
    panelForwarded: '✉️ Передала бухгалтеру запис і його розшифровку. Відповідь буде в розділі «Повідомлення».',
  },
}

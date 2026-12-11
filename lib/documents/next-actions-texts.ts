/**
 * „Co z tym zrobić?” – asystent akcji dla dokumentu (załącznik z Poczty, plik z Moich dokumentów).
 * Teksty i słowa kluczowe wersji kraju (UA). W PL i SK różni się tylko ten plik.
 */
export const NA = {
  button: 'Що з цим зробити?',
  menuItem: 'Що з цим зробити? (MiSKA)',
  buttonHint: 'Зберегти в Моїх документах – MiSKA перевірить, що це, і підкаже, що далі (Покупки, поліс, картка працівника, протокол, проєкт…)',
  buttonHintSaved: 'Вже в Моїх документах – MiSKA підкаже, що далі',
  allAttachments: (n: number) => `Усі вкладення (${n}): що з ними зробити?`,
  selected: (n: number) => `Позначено: ${n}`,
  selectAttachment: 'Позначити вкладення',
  clearSelection: 'Зняти позначку',
  stepDownload: (name: string) => `Завантажую вкладення: ${name}…`,
  stepSave: (name: string) => `Зберігаю в Моїх документах і розпізнаю: ${name}…`,
  stepSaveMany: (i: number, n: number) => `Зберігаю і розпізнаю вкладення: ${i} з ${n}…`,
  noCompany: 'Виберіть компанію вгорі екрана, щоб зберегти файл у її документах.',
  saveFailed: (name: string, why: string) => `${name}: ${why}`,
  hiddenDuplicate: 'Цей файл уже є в документах компанії (його додав хтось інший).',

  title: 'Що з цим зробити?',
  titleMany: (n: number) => `Що зробити з цими документами (${n})?`,
  savedNote: 'Збережено в Моїх документах.',
  savedNoteMany: (n: number) => `Усі (${n}) вже в Моїх документах.`,
  thinking: 'MiSKA перевіряє документ…',
  unsure: 'Не впевнена, що це за документ. Виберіть, що з ним зробити:',
  proposeHead: 'MiSKA пропонує',
  otherHead: 'Інші дії',
  allHead: 'Що хочете зробити?',
  alreadyDone: 'Уже зроблено',
  open: 'Відкрити',
  openDocuments: 'Відкрити в Моїх документах',
  done: 'Готово',
  close: 'Закрити',
  perDocHint: 'Дія стосується одного документа – виберіть, якого:',
  forAll: (n: number) => `для всіх (${n})`,
  onlyPdf: 'лише PDF',
  onlyPdfImage: 'лише PDF або фото',
  partial: (ok: number, n: number) => `Зроблено для ${ok} з ${n}.`,

  kind: {
    cost_invoice: 'вхідний рахунок (витрата)',
    sales_invoice: 'вихідний рахунок (продаж)',
    receipt: 'чек',
    protocol: 'акт / протокол виконаних робіт',
    policy: 'страховий документ (поліс, умови страхування)',
    contract: 'договір або додаткова угода',
    employee: 'документ працівника',
    bhp: 'охорона праці, медогляд або допуски працівника',
    offer: 'пропозиція або запит пропозиції',
    tender: 'тендерний документ',
    official: 'лист від держоргану',
    bank: 'виписка або підтвердження з банку',
    payroll: 'відомість зарплати від бухгалтера',
    other: 'інший документ',
  } as Record<string, string>,
  looksLike: (kind: string) => `Схоже на: ${kind}.`,
  looksLikeMany: 'Розпізнані документи:',

  action: {
    save: 'Лише зберегти в Моїх документах',
    purchase: 'Додати до Покупок',
    invoice: 'Виставити рахунок на підставі',
    protocol: 'Протокол: підпис, відповідь, рахунок',
    protocolMove: 'Перенести до Протоколів',
    policy: 'Додати до поліса',
    worker: 'Додати до картки працівника',
    contract: 'До папки або договору',
    project: 'Прив’язати до проєкту / об’єкта',
    coworker: 'Надіслати колезі в MiSK',
    mail: 'Переслати листом',
    sign: 'Підписати або поставити печатку',
    tax: 'Перенести до «Податки і ZUS»',
  } as Record<string, string>,
  actionHint: {
    save: 'Файл залишається в Моїх документах, більше нічого не відбувається.',
    purchase: 'Рахунки-фактури → Покупки: MiSKA прочитає рахунок, потім ви його опишете і затвердите.',
    invoice: 'MiSKA прочитає роботи і суми та підготує чернетку вихідного рахунку.',
    protocol: 'Перегляд із підписом, «Відповісти всім із протоколом» і рахунок.',
    protocolMove: 'Рахунки-фактури → Протоколи приймання робіт.',
    policy: 'Мої поліси: до наявного поліса або новий поліс із документа.',
    worker: 'Кадри → картка вибраної особи (медогляд, охорона праці, договори, лікарняні…).',
    contract: 'Мої документи → папка (напр. Договори) і прив’язка до договору.',
    project: 'Документ буде видно в проєкті (витрати, документи об’єкта).',
    coworker: 'Сповіщення в дзвіночку і на телефоні у вибраної особи з компанії.',
    mail: 'Новий лист із цим файлом у вкладенні.',
    sign: 'Печатка і підпис на PDF або КЕП.',
    tax: 'Лист від податкової або фонду потрапить до «Податки і ZUS».',
  } as Record<string, string>,
  target: {
    policy: (label: string) => `до поліса ${label}`,
    worker: (label: string) => `для: ${label}`,
    project: (label: string) => `до: ${label}`,
  },
  doneLabel: {
    purchase: 'У Покупках',
    policy: 'Прив’язано до поліса',
    sales: 'Чернетка в Продажах',
    protocol: 'У Протоколах',
  } as Record<string, string>,

  // Вікно «Додати до поліса»
  policyTitle: 'Додати до поліса',
  policyIntro: 'Виберіть поліс із «Мої поліси» або дозвольте MiSKA прочитати документ і підібрати поліс самій (той самий номер поліса → прив’язка, новий номер → новий поліс).',
  policyAuto: 'MiSKA: прочитай і підбери сама',
  policyAutoBusy: 'MiSKA читає поліс…',
  policyPick: 'Поліс',
  policyPickPlaceholder: 'Виберіть поліс',
  policySuggested: 'пропонований',
  policyNone: 'У «Мої поліси» ще немає полісів. Скористайтеся «MiSKA: прочитай і підбери сама» – поліс додасться з документа.',
  policyLink: 'Прив’язати до цього поліса',
  policyLinked: (label: string) => `Прив’язано до поліса ${label}`,
  policyOpen: 'Мої поліси',
  policyNoAccess: 'Для полісів потрібен доступ «Поліси, транспорт і лізинг».',
  policyUntil: (date: string) => `до ${date}`,

  // Вікно «Надіслати колезі»
  coworkerTitle: 'Надіслати колезі в MiSK',
  coworkerIntro: 'Вибрана особа отримає сповіщення з посиланням на документ (у дзвіночку і на телефоні).',
  coworkerPerson: 'Особа',
  coworkerPlaceholder: 'Виберіть особу з компанії',
  coworkerNote: 'Повідомлення (необов’язково)',
  coworkerNotePlaceholder: 'напр. Перевір, будь ласка, і прив’яжи до об’єкта',
  coworkerSend: 'Надіслати',
  coworkerNone: 'У цій компанії немає інших осіб із доступом.',
  coworkerDone: (name: string) => `Надіслано: ${name}`,

  // Вікно «Проєкт»
  projectTitle: 'Прив’язати до проєкту / об’єкта',
  projectSave: 'Прив’язати',
  projectDone: (name: string) => `Прив’язано до: ${name}`,

  purchaseBusy: 'MiSKA читає рахунок і додає його до Покупок…',
  purchaseDone: 'Додано до Рахунки-фактури → Покупки',
  purchaseOpen: 'Відкрити в Покупках',
  invoiceBusy: 'MiSKA читає документ і готує чернетку рахунку…',
  invoiceDone: 'Чернетка рахунку готова – перевірте дані і натисніть «Виставити»',
  taxZus: 'Пенсійний фонд / ЄСВ',
  taxUs: 'Податкова (ДПС)',
  taxDone: 'Перенесено до «Податки і ZUS»',
  errGeneric: 'Не вдалося. Спробуйте ще раз.',
}

/**
 * Słowa kluczowe do wstępnego rozpoznania (nazwa pliku, temat i nadawca maila, kontrahent, opis AI).
 * Tekst jest wcześniej zamieniony na małe litery bez znaków diakrytycznych (й → и, ї → і).
 * Cyrylica: bez \b i \w (w JS działają tylko dla łaciny) – zamiast \w* jest [^ ]*.
 */
export const NA_KEYWORDS: Record<string, RegExp> = {
  policy:
    /поліс|полис|страху|страхов|осаго|осцпв|каско|зелена карта|green card|уніка|арсенал страх|оранта|провідна|інго|ingo|uniqa|vuso|вусо|arx|княжа|гардіан|експрес страх|polis|ubezpiecz|insurance|policy/,
  bhp: /охорон[^ ]* праці|медогляд|медичн[^ ]* огляд|медичн[^ ]* довідк|інструктаж|допуск|посвідчен[^ ]* (про|з) перевірк|навчанн[^ ]* (з|по) охорон|\bbhp\b|badani|szkoleni|uprawnieni/,
  employee:
    /трудов[^ ]* (книжк|договір|договор)|резюме|\bcv\b|лікарнян|заяв[^ ]* на відпустк|відпустк|паспорт|ідентифікац|рнокпп|звільнен|наказ про (прийнят|звільн)|особов[^ ]* картк|військов[^ ]* квиток|дозвіл на працевлаштув|swiadectw|umow[^ ]* o prace|\bl4\b|zwolnieni|wypowiedzeni/,
  tender: /тендер|prozorro|прозорро|публічн[^ ]* закупів|закупівл[^ ]* (процедур|оголош)|przetarg/,
  offer: /пропозиці|комерційн|кошторис|прайс|цінов[^ ]* пропоз|запит[^ ]* ціни|ofert|wycen|kosztorys/,
  official:
    /податков|дпс|пенсійн[^ ]* фонд|пфу|єсв|есв|повідомлен[^ ]* (про|від)|рішенн|вимог[^ ]* (про|щодо)|постанов|виконавч|суд|ухвал|e-?кабінет|електронн[^ ]* кабінет|дія|декларац|urzad|\bzus\b|skarbow|komornik/,
  protocol: /протокол|акт[^ ]* (виконаних|приймання|здачі|наданих)|акт кб|кб-2|кб-3|protok|odbior/,
  contract: /договір|договор|контракт|додатков[^ ]* угод|угода|\bnda\b|регламент|umow|aneks/,
  invoice: /рахунок|рахунок-фактур|видатков[^ ]* накладн|накладн|інвойс|invoice|faktur|\bfv\b|proforma|pro forma/,
  receipt: /чек|фіскальн|paragon|receipt/,
  bank: /виписк|платіжн[^ ]* (інструкц|доручен)|квитанц|підтвердженн[^ ]* (платеж|оплат|переказ)|wyciag|\bmt940\b/,
}

/** Nazwy ubezpieczycieli do dopasowania polisy (po wpisanym ubezpieczycielu w „Мої поліси”), po plain(). */
export const NA_INSURERS = ['уніка', 'uniqa', 'арсенал', 'оранта', 'провідна', 'інго', 'ingo', 'vuso', 'вусо', 'arx', 'княжа', 'гардіан', 'експрес страхування', 'тас', 'tas', 'usg', 'pzu', 'брокбізнес', 'універсальна', 'інтер плюс', 'allianz', 'axa', 'colonnade']

export const NA_LOCALE = 'uk-UA'

/** Пошта → виділений текст листа: плаваюча панель і меню правої кнопки. */
export const NS = {
  copy: 'Копіювати',
  copied: 'Скопійовано',
  ask: 'Запитати MiSKA',
  askPrefix: 'Поясни і скажи, що мені з цим зробити:',
  send: 'Надіслати / переслати',
  pdf: 'Зробити PDF',
  pdfBusy: 'Роблю PDF і зберігаю в Моїх документах…',
  pdfName: (subject: string) => `${(subject || 'Фрагмент листа').replace(/[\\/:*?"<>|]+/g, ' ').trim().slice(0, 80)} – фрагмент.pdf`,
  pdfMeta: (from: string, date: string) => `Фрагмент електронного листа · від: ${from} · ${date}`,
  note: 'Додати нотатку',
  reminder: 'Нагадування',
  more: 'Більше',
  noteTitle: 'Нотатка з листа',
  noteIntro: 'Нотатка потрапить до Моїх документів (тип «Нотатка») – з контрагентом і проєктом, щоб її легко знайти.',
  noteName: 'Назва',
  noteText: 'Текст',
  noteCounterparty: 'Контрагент',
  noteProject: 'Проєкт / об’єкт',
  noteSave: 'Зберегти нотатку',
  noteDone: 'Нотатку збережено в Моїх документах',
  reminderTitle: 'Нагадування в календарі',
  reminderIntro: 'MiSKA підготує подію для вашого календаря (Outlook, Google, телефон) з цим текстом. Відкрийте завантажений файл .ics, щоб додати її до календаря.',
  reminderWhen: 'Коли',
  reminderWhat: 'Чого стосується',
  reminderSave: 'Додати до календаря',
  reminderDone: 'Файл календаря завантажено – відкрийте його, щоб додати нагадування',
  cancel: 'Скасувати',
}

/** Komunikaty serwera (trasy /api/documents/next-actions, /api/documents/[id]/to-policy, /api/poczta/text-pdf). */
export const NA_SRV = {
  noDocs: 'Немає документів',
  readFailed: 'Не вдалося прочитати документи',
  noCompany: 'Документ не прив’язаний до компанії',
  notFound: 'Не знайдено',
  noFleet: 'Для полісів потрібен доступ «Поліси, транспорт і лізинг».',
  policyForeign: 'Цей поліс не належить цій компанії',
  pickPolicy: 'Виберіть поліс',
  downloadFailed: 'Не вдалося завантажити файл документа',
  policyNotReadable: 'MiSKA прочитає поліс із PDF або фото. Виберіть поліс зі списку.',
  policyNotFound: 'MiSKA не знайшла в цьому файлі даних поліса (номер, страховик, строк). Виберіть поліс зі списку.',
  policyHint: 'страховий поліс',
  linked: (number: string) => `Документ прив’язано до поліса ${number} у «Мої поліси».`,
  policyLabel: (insurer: string | null, number: string, object?: string | null) => `${insurer ? `${insurer} ` : ''}№ ${number}${object ? ` · ${object}` : ''}`,
  selectText: 'Виділіть текст у листі',
  pdfTitle: 'Фрагмент листа',
  pdfCreator: 'MiSK – Moja Interaktywna Super Księgowa',
}

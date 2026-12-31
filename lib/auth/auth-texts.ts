import { APP_LOCALE, APP_TIME_ZONE } from '@/lib/country'

/**
 * Teksty serwera przy logowaniu, rejestracji i resecie hasła (PL).
 * W wersjach SK/UA ten plik ma teksty w języku kraju (serwer ich nie tłumaczy).
 */
export const AUTH_T = {
  weakLogin:
    'Цей пароль занадто простий і погано захищає акаунт, тому його заблоковано. Натисніть «Забули пароль?» – ми надішлемо код на e-mail, і ви встановите новий пароль.',
  weakNew:
    'Цей пароль занадто простий (його легко вгадати). Придумайте інший, наприклад кілька слів або літери з цифрами.',
  breachedNew:
    'Цей пароль з’являвся у витоках даних з інших сервісів, тож зловмисники мають його у своїх списках. Придумайте інший.',
  codeSent: 'Ми надіслали 6-значний код на вказану адресу e-mail. Введіть його, щоб завершити.',
  codeWrong: 'Код неправильний або його термін дії минув. Перевірте e-mail або надішліть новий код.',
  loginBlocked:
    'Забагато невдалих спроб. Спробуйте за кілька хвилин або натисніть «Забули пароль?» – після встановлення нового пароля кодом з e-mail ви увійдете одразу.',
  codeTooMany: 'Забагато спроб. Зачекайте трохи й надішліть новий код.',
  registerEmailUnavailable:
    'Реєстрація тимчасово недоступна: ми не можемо надіслати код підтвердження адреси e-mail. Спробуйте за хвилину або напишіть нам: kontakt@mojasuperksiegowa.pl.',
  codeSendFailed: 'Не вдалося надіслати e-mail з кодом. Спробуйте трохи пізніше.',
  resetDone: 'Пароль змінено. Увійдіть з новим паролем.',
  emailInvalid: 'Вкажіть правильну адресу e-mail',
  saveFailed: 'Не вдалося змінити пароль',
  passwordShort: 'Пароль має містити щонайменше 8 символів',
  passwordLong: 'Пароль може містити не більше 72 символів',
  relogin: 'Увійдіть ще раз',
  logoutOthersFailed: 'Не вдалося вийти на інших пристроях. Спробуйте трохи пізніше.',
  /** Nazwa nadawcy e-maili z kodem */
  emailSender: 'MiSK – Моя Інтерактивна Супер Бухгалтерка',
  emailSubject: {
    register: 'Код підтвердження адреси e-mail',
    reset: 'Код для встановлення нового пароля',
  },
  // Treść e-maila z kodem we wszystkich językach programu: lib/auth/email-code-texts.ts
}

/** Potwierdzanie numeru WhatsApp kodem wysłanym Z tego numeru (PL). */
export const PHONE_T = {
  invalid: 'Неправильний номер. Введіть, наприклад, +380 67 123 45 67',
  taken: 'Цей номер уже прив’язаний до іншого акаунта. Один номер WhatsApp = один акаунт.',
  /** WhatsApp: numer jest na kilku prawdziwych kontach – MiSKa nie zgaduje, do którego konta zapisać */
  waAmbiguous:
    'Цей номер WhatsApp прив’язаний до кількох акаунтів у MiSK, тому я не знаю, у якому акаунті зберегти повідомлення – нічого не збережено.\nНапишіть у підтримку MiSK або увійдіть в акаунт, яким не користуєтеся, і вкажіть там інший номер (WhatsApp → «Мій номер»). Потім надішліть повідомлення ще раз.',
  saveFailed: 'Не вдалося зберегти номер. Спробуйте трохи пізніше.',
  tooMany: 'Забагато спроб додати номер. Спробуйте через годину.',
  /** Tekst wiadomości, którą osoba wysyła z telefonu na WhatsApp MiSKi */
  message: (code: string) => `КОД ${code}`,
  confirmed: (name: string | null) =>
    `Номер підтверджено${name ? ` для акаунта ${name}` : ''}. Тепер ви можете писати сюди MiSKA, надсилати документи й отримувати сповіщення.`,
  takenReply:
    'Цей номер не можна додати: він уже прив’язаний до іншого акаунта. Спочатку видаліть його з того акаунта в застосунку.',
  /** Numer zajęty: prośba poszła do właściciela numeru (lib/whatsapp/phone-claims.ts) */
  claimSent:
    'Цей номер уже використовується в іншому акаунті. Ми попросили власника номера підтвердити. Зачекайте на перевірку – номер буде перенесено лише тоді, коли власник погодиться.',
  claimPendingNote: (phone: string) =>
    `Номер ${phone} чекає на згоду власника (він уже використовується в іншому акаунті).`,
  claimRejectedNote: (phone: string) => `Власник номера ${phone} не погодився на його перенесення.`,
  /** Kod wysłany z telefonu, który jest już na innym koncie: osoba trzyma ten telefon, więc może od razu zdecydować */
  claimCodeReply: (who: string) =>
    `Цей номер уже прив’язаний до іншого акаунта (${who}). Якщо це ваш новий акаунт і ви хочете перенести номер, напишіть у відповідь: ЦЕ Я. Якщо не знаєте, про що йдеться, напишіть: ЦЕ НЕ Я – номер залишиться там, де є.`,
  /** WhatsApp do właściciela numeru */
  claimOwnerWhatsApp: (who: string) =>
    `Увага: інший акаунт (${who}) намагається додати ваш номер WhatsApp. Номер залишається у вашому акаунті, доки ви не погодитеся.\n` +
    `Якщо це ви і хочете перенести номер на той акаунт, напишіть у відповідь: ЦЕ Я\nЯкщо це не ви, напишіть: ЦЕ НЕ Я`,
  claimOwnerSender: 'MiSKA (безпека акаунта)',
  claimApprovedReply: (who: string) =>
    `Готово: номер перенесено на акаунт ${who}. Відтепер повідомлення з цього номера надходять туди.`,
  claimRejectedReply: 'Відхилено. Номер залишається у вашому акаунті, а той акаунт його не отримає.',
  claimManyReply:
    'Цей номер зараз просять кілька акаунтів, тому «ЦЕ Я» нічого не переносить.\nЯкщо це ви створюєте новий акаунт, зачекайте трохи і додайте номер ще раз. Якщо ні – відповідайте «ЦЕ НЕ Я».',
  claimGone: 'Цей запит щодо номера вже неактуальний.',
  /** Okno po zalogowaniu u właściciela numeru */
  claimDialogTitle: 'Інший акаунт хоче використовувати ваш номер WhatsApp',
  claimDialogText: (phone: string, who: string, when: string) =>
    `${when} акаунт ${who} намагався додати номер ${phone}, який прив’язаний до вашого акаунта. Номер залишається у вас, доки ви не вирішите.`,
  claimApprove: 'Це я – перенести номер на той акаунт',
  claimReject: 'Це не я – відхилити',
  claimLater: 'Пізніше',
  claimApprovedToast: 'Номер перенесено на інший акаунт',
  claimRejectedToast: 'Відхилено. Номер залишається у вашому акаунті.',
}

/** Alert o nieudanych próbach logowania na konto (lib/auth/login-alert.ts), PL. */
export const LOGIN_ALERT_T = {
  timeZone: APP_TIME_ZONE,
  locale: 'uk-UA',
  device: { phone: 'телефон', tablet: 'планшет', desktop: 'комп’ютер' } as Record<string, string>,
  subject: {
    password: 'Хтось намагається увійти у ваш акаунт MiSK',
    totp: 'Важливо: хтось ввів правильний пароль до вашого акаунта MiSK',
  },
  pushTitle: { password: 'Спроби входу у ваш акаунт', totp: 'Хтось знає ваш пароль до MiSK' },
  pushBody: (count: number) => `Невдалих спроб: ${count}. Якщо це не ви, змініть пароль.`,
  pushBodyTotp: 'Пароль був правильний, вхід зупинив код двоетапної перевірки. Змініть пароль.',
  body: (o: { kind: 'password' | 'totp'; count: number; when: string; device: string; ip: string; blocked: boolean }) =>
    (o.kind === 'totp'
      ? 'Хтось ввів правильний пароль до вашого акаунта в MiSK, але не ввів код із застосунку (двоетапна перевірка), тому не увійшов.'
      : `Було ${o.count} невдалих спроб увійти у ваш акаунт у MiSK (неправильний пароль).` +
        (o.blocked ? ' Вхід у цей акаунт тепер призупинено на 15 хвилин.' : '')) +
    `\n\nОстання спроба: ${o.when}\nПристрій: ${o.device}\nIP-адреса: ${o.ip}` +
    '\n\nЯкщо це були ви (наприклад, помилилися в паролі), нічого робити не треба.' +
    '\n\nЯкщо це не ви: змініть пароль (Налаштування → «Зміна пароля»), натисніть там «Вийти на інших пристроях» і увімкніть двоетапну перевірку. ' +
    'Ніхто не увійшов в акаунт – лише намагався.' +
    (o.kind === 'totp'
      ? ' Пароль уже знає хтось інший, тому змініть його якнайшвидше, також в інших сервісах, де ви його використовуєте.'
      : ''),
  button: 'Змінити пароль',
}

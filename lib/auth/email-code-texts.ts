import { AUTH_T } from '@/lib/auth/auth-texts'
import type { UiLanguage } from '@/lib/i18n/core'
import type { BrandedEmail } from '@/lib/email/brand-layout'

/**
 * E-mail z kodem (rejestracja, nowe hasło) w języku programu, który osoba wybrała na stronie
 * (ciasteczko msk_lang). Polski tekst jest w AUTH_T, pozostałe języki tutaj – tłumaczone raz, w repo.
 * Logo z podpisem „Moja Interaktywna Super Księgowa” w języku e-maila: public/images/email/misk-logo-<język>.png.
 */

export type EmailCodePurpose = 'register' | 'reset'
/** Treść e-maila: „join” = właściciel z zaproszenia potwierdza adres konta przed wejściem do firmy */
export type EmailCodeMessage = EmailCodePurpose | 'join'

interface Texts {
  sender: string
  subject: Record<EmailCodeMessage, string>
  logoAlt: string
  preheader: (code: string) => string
  title: Record<EmailCodeMessage, string>
  hello: string
  intro: Record<EmailCodeMessage, string>
  codeNote: string
  button: string
  /** Pod przyciskiem: strona zamknięta? link otworzy ją z wpisanym kodem */
  linkNote: string
  outro: Record<EmailCodeMessage, string>
  never: string
  slogan: string
  footer: string[]
  /** Wersja tekstowa */
  bodyCode: Record<EmailCodeMessage, (code: string) => string>
  bodyLink: (url: string) => string
  bodyNote: string
  bodySign: string
}

const PL: Texts = {
  sender: AUTH_T.emailSender,
  subject: { ...AUTH_T.emailSubject, join: 'Twój kod do dołączenia do firmy w MiSK' },
  logoAlt: 'MiSK – Moja Interaktywna Super Księgowa',
  preheader: code => `Kod: ${code}. Ważny 15 minut.`,
  title: { register: 'Potwierdź swój adres e-mail', reset: 'Ustaw nowe hasło', join: 'Potwierdź swój adres e-mail' },
  hello: 'Dzień dobry,',
  intro: {
    register:
      'dziękujemy za wybranie MiSK – Mojej Interaktywnej Super Księgowej. Żeby dokończyć zakładanie konta, wpisz w programie ten kod:',
    reset: 'otrzymaliśmy prośbę o ustawienie nowego hasła do Twojego konta w MiSK. Wpisz w programie ten kod:',
    join: 'ktoś zalogowany na Twoje konto w MiSK chce dołączyć do firmy jako jej właściciel. Jeśli to Ty, wpisz w programie ten kod:',
  },
  codeNote: 'Kod jest ważny 15 minut i działa tylko raz.',
  button: 'Ustaw nowe hasło',
  linkNote:
    'Zamknęła Ci się strona? Kliknij przycisk – otworzy się okno z już wpisanym kodem, wystarczy podać nowe hasło.',
  outro: {
    register:
      'Jeśli to nie Ty zakładasz konto, po prostu zignoruj tę wiadomość – bez kodu nikt nie założy konta na Twój adres.',
    reset: 'Jeśli to nie Ty, zignoruj tę wiadomość – bez kodu nikt nie zmieni Twojego hasła.',
    join: 'Jeśli to nie Ty, zignoruj tę wiadomość – bez kodu nikt nie dołączy do firmy z Twoim adresem.',
  },
  never: 'Nigdy nie prosimy o podanie tego kodu przez telefon ani w odpowiedzi na e-mail.',
  slogan: 'MiSK – mniej gonienia klientów',
  footer: ['Zespół MiSK', 'Masz pytania? Napisz albo zadzwoń:'],
  bodyCode: {
    register: code => `Twój kod do założenia konta w MiSK: ${code}`,
    reset: code => `Twój kod do ustawienia nowego hasła w MiSK: ${code}`,
    join: code => `Twój kod do dołączenia do firmy w MiSK: ${code}`,
  },
  bodyLink: url => `Strona się zamknęła? Otwórz ten link – kod będzie już wpisany, podasz tylko nowe hasło:\n${url}`,
  bodyNote:
    'Kod jest ważny 15 minut i działa tylko raz. Jeśli to nie Ty, zignoruj tę wiadomość – bez kodu nikt nie zmieni hasła ani nie założy konta na Twój adres.',
  bodySign: 'Zespół MiSK – mniej gonienia klientów',
}

const EN: Texts = {
  sender: 'MiSK – My Interactive Super Accountant',
  subject: {
    register: 'Your code to create a MiSK account',
    reset: 'Your code to set a new MiSK password',
    join: 'Your code to join a company in MiSK',
  },
  logoAlt: 'MiSK – My Interactive Super Accountant',
  preheader: code => `Code: ${code}. Valid for 15 minutes.`,
  title: { register: 'Confirm your e-mail address', reset: 'Set a new password', join: 'Confirm your e-mail address' },
  hello: 'Hello,',
  intro: {
    register:
      'thank you for choosing MiSK – My Interactive Super Accountant. To finish creating your account, enter this code in the app:',
    reset: 'we received a request to set a new password for your MiSK account. Enter this code in the app:',
    join: 'someone signed in to your MiSK account wants to join a company as its owner. If this is you, enter this code in the app:',
  },
  codeNote: 'The code is valid for 15 minutes and works only once.',
  button: 'Set a new password',
  linkNote:
    'Closed the page? Click the button – it opens the window with the code already filled in, just enter a new password.',
  outro: {
    register:
      'If you are not creating an account, simply ignore this message – without the code nobody can create an account with your address.',
    reset: "If this wasn't you, ignore this message – without the code nobody can change your password.",
    join: "If this wasn't you, ignore this message – without the code nobody can join the company with your address.",
  },
  never: 'We never ask for this code by phone or in a reply to an e-mail.',
  slogan: 'MiSK – less chasing clients',
  footer: ['The MiSK team', 'Questions? Write or call us:'],
  bodyCode: {
    register: code => `Your code to create a MiSK account: ${code}`,
    reset: code => `Your code to set a new MiSK password: ${code}`,
    join: code => `Your code to join a company in MiSK: ${code}`,
  },
  bodyLink: url => `Page closed? Open this link – the code will be filled in, you only enter a new password:\n${url}`,
  bodyNote:
    "The code is valid for 15 minutes and works only once. If this wasn't you, ignore this message – without the code nobody can change the password or create an account with your address.",
  bodySign: 'The MiSK team – less chasing clients',
}

const DE: Texts = {
  sender: 'MiSK – Meine Interaktive Super-Buchhalterin',
  subject: {
    register: 'Ihr Code zum Erstellen eines MiSK-Kontos',
    reset: 'Ihr Code zum Festlegen eines neuen MiSK-Passworts',
    join: 'Ihr Code zum Beitritt zu einer Firma in MiSK',
  },
  logoAlt: 'MiSK – Meine Interaktive Super-Buchhalterin',
  preheader: code => `Code: ${code}. 15 Minuten gültig.`,
  title: {
    register: 'Bestätigen Sie Ihre E-Mail-Adresse',
    reset: 'Neues Passwort festlegen',
    join: 'Bestätigen Sie Ihre E-Mail-Adresse',
  },
  hello: 'Guten Tag,',
  intro: {
    register:
      'vielen Dank, dass Sie sich für MiSK – Meine Interaktive Super-Buchhalterin entschieden haben. Um die Kontoerstellung abzuschließen, geben Sie diesen Code im Programm ein:',
    reset:
      'wir haben eine Anfrage erhalten, ein neues Passwort für Ihr MiSK-Konto festzulegen. Geben Sie diesen Code im Programm ein:',
    join: 'jemand, der in Ihrem MiSK-Konto angemeldet ist, möchte einer Firma als Inhaber beitreten. Wenn Sie das sind, geben Sie diesen Code im Programm ein:',
  },
  codeNote: 'Der Code ist 15 Minuten gültig und funktioniert nur einmal.',
  button: 'Neues Passwort festlegen',
  linkNote:
    'Seite geschlossen? Klicken Sie auf die Schaltfläche – das Fenster öffnet sich mit bereits eingetragenem Code, Sie geben nur noch das neue Passwort ein.',
  outro: {
    register:
      'Wenn nicht Sie das Konto erstellen, ignorieren Sie diese Nachricht einfach – ohne den Code kann niemand ein Konto mit Ihrer Adresse anlegen.',
    reset: 'Wenn Sie das nicht waren, ignorieren Sie diese Nachricht – ohne den Code kann niemand Ihr Passwort ändern.',
    join: 'Wenn Sie das nicht waren, ignorieren Sie diese Nachricht – ohne den Code kann niemand mit Ihrer Adresse der Firma beitreten.',
  },
  never: 'Wir fragen diesen Code niemals telefonisch oder per Antwort auf eine E-Mail ab.',
  slogan: 'MiSK – weniger Kunden hinterherlaufen',
  footer: ['Ihr MiSK-Team', 'Fragen? Schreiben Sie uns oder rufen Sie an:'],
  bodyCode: {
    register: code => `Ihr Code zum Erstellen eines MiSK-Kontos: ${code}`,
    reset: code => `Ihr Code zum Festlegen eines neuen MiSK-Passworts: ${code}`,
    join: code => `Ihr Code zum Beitritt zu einer Firma in MiSK: ${code}`,
  },
  bodyLink: url =>
    `Seite geschlossen? Öffnen Sie diesen Link – der Code ist bereits eingetragen, Sie geben nur das neue Passwort ein:\n${url}`,
  bodyNote:
    'Der Code ist 15 Minuten gültig und funktioniert nur einmal. Wenn Sie das nicht waren, ignorieren Sie diese Nachricht – ohne den Code kann niemand das Passwort ändern oder ein Konto mit Ihrer Adresse anlegen.',
  bodySign: 'Ihr MiSK-Team – weniger Kunden hinterherlaufen',
}

const RU: Texts = {
  sender: 'MiSK – Мой Интерактивный Супер Бухгалтер',
  subject: {
    register: 'Ваш код для создания аккаунта в MiSK',
    reset: 'Ваш код для установки нового пароля в MiSK',
    join: 'Ваш код для присоединения к фирме в MiSK',
  },
  logoAlt: 'MiSK – Мой Интерактивный Супер Бухгалтер',
  preheader: code => `Код: ${code}. Действует 15 минут.`,
  title: {
    register: 'Подтвердите адрес электронной почты',
    reset: 'Установите новый пароль',
    join: 'Подтвердите адрес электронной почты',
  },
  hello: 'Здравствуйте,',
  intro: {
    register:
      'спасибо, что выбрали MiSK – Мой Интерактивный Супер Бухгалтер. Чтобы завершить создание аккаунта, введите в программе этот код:',
    reset: 'мы получили запрос на установку нового пароля для вашего аккаунта в MiSK. Введите в программе этот код:',
    join: 'кто-то, вошедший в ваш аккаунт MiSK, хочет присоединиться к фирме как её владелец. Если это вы, введите в программе этот код:',
  },
  codeNote: 'Код действует 15 минут и срабатывает только один раз.',
  button: 'Установить новый пароль',
  linkNote:
    'Страница закрылась? Нажмите кнопку – откроется окно с уже введённым кодом, останется только указать новый пароль.',
  outro: {
    register:
      'Если аккаунт создаёте не вы, просто проигнорируйте это письмо – без кода никто не создаст аккаунт на ваш адрес.',
    reset: 'Если это были не вы, проигнорируйте это письмо – без кода никто не изменит ваш пароль.',
    join: 'Если это были не вы, проигнорируйте это письмо – без кода никто не присоединится к фирме с вашим адресом.',
  },
  never: 'Мы никогда не просим сообщить этот код по телефону или в ответном письме.',
  slogan: 'MiSK – меньше гоняться за клиентами',
  footer: ['Команда MiSK', 'Есть вопросы? Напишите или позвоните:'],
  bodyCode: {
    register: code => `Ваш код для создания аккаунта в MiSK: ${code}`,
    reset: code => `Ваш код для установки нового пароля в MiSK: ${code}`,
    join: code => `Ваш код для присоединения к фирме в MiSK: ${code}`,
  },
  bodyLink: url =>
    `Страница закрылась? Откройте эту ссылку – код уже будет введён, останется указать новый пароль:\n${url}`,
  bodyNote:
    'Код действует 15 минут и срабатывает только один раз. Если это были не вы, проигнорируйте это письмо – без кода никто не изменит пароль и не создаст аккаунт на ваш адрес.',
  bodySign: 'Команда MiSK – меньше гоняться за клиентами',
}

const UK: Texts = {
  sender: 'MiSK – Моя Інтерактивна Супер Бухгалтерка',
  subject: {
    register: 'Ваш код для створення облікового запису в MiSK',
    reset: 'Ваш код для встановлення нового пароля в MiSK',
    join: 'Ваш код для приєднання до фірми в MiSK',
  },
  logoAlt: 'MiSK – Моя Інтерактивна Супер Бухгалтерка',
  preheader: code => `Код: ${code}. Дійсний 15 хвилин.`,
  title: {
    register: 'Підтвердьте адресу електронної пошти',
    reset: 'Встановіть новий пароль',
    join: 'Підтвердьте адресу електронної пошти',
  },
  hello: 'Добрий день,',
  intro: {
    register:
      'дякуємо, що обрали MiSK – Мою Інтерактивну Супер Бухгалтерку. Щоб завершити створення облікового запису, введіть у програмі цей код:',
    reset:
      'ми отримали запит на встановлення нового пароля до вашого облікового запису в MiSK. Введіть у програмі цей код:',
    join: 'хтось, хто увійшов у ваш обліковий запис MiSK, хоче приєднатися до фірми як її власник. Якщо це ви, введіть у програмі цей код:',
  },
  codeNote: 'Код дійсний 15 хвилин і спрацьовує лише один раз.',
  button: 'Встановити новий пароль',
  linkNote:
    'Сторінка закрилася? Натисніть кнопку – відкриється вікно з уже введеним кодом, залишиться лише вказати новий пароль.',
  outro: {
    register:
      'Якщо обліковий запис створюєте не ви, просто проігноруйте цей лист – без коду ніхто не створить обліковий запис на вашу адресу.',
    reset: 'Якщо це були не ви, проігноруйте цей лист – без коду ніхто не змінить ваш пароль.',
    join: 'Якщо це були не ви, проігноруйте цей лист – без коду ніхто не приєднається до фірми з вашою адресою.',
  },
  never: 'Ми ніколи не просимо повідомити цей код телефоном або у відповіді на лист.',
  slogan: 'MiSK – менше бігати за клієнтами',
  footer: ['Команда MiSK', 'Маєте запитання? Напишіть або зателефонуйте:'],
  bodyCode: {
    register: code => `Ваш код для створення облікового запису в MiSK: ${code}`,
    reset: code => `Ваш код для встановлення нового пароля в MiSK: ${code}`,
    join: code => `Ваш код для приєднання до фірми в MiSK: ${code}`,
  },
  bodyLink: url =>
    `Сторінка закрилася? Відкрийте це посилання – код уже буде введено, залишиться вказати новий пароль:\n${url}`,
  bodyNote:
    'Код дійсний 15 хвилин і спрацьовує лише один раз. Якщо це були не ви, проігноруйте цей лист – без коду ніхто не змінить пароль і не створить обліковий запис на вашу адресу.',
  bodySign: 'Команда MiSK – менше бігати за клієнтами',
}

export const EMAIL_CODE_T: Record<UiLanguage, Texts> = { pl: PL, en: EN, de: DE, ru: RU, uk: UK }

/** Logo e-maila z podpisem w danym języku (pl = oryginał). */
export function emailLogoPath(lang: UiLanguage): string {
  return lang === 'pl' ? '/images/email/misk-logo.png' : `/images/email/misk-logo-${lang}.png`
}

/**
 * Link „otwórz okno nowego hasła z wpisanym kodem”. Kod i adres są po „#”, więc nie trafiają
 * do serwera, logów ani nagłówka Referer – czyta je tylko strona logowania w przeglądarce.
 */
export function resetLink(base: string, email: string, code: string): string {
  return `${base.replace(/\/$/, '')}/login#nowe-haslo=${code}&e=${encodeURIComponent(email.trim().toLowerCase())}`
}

export function emailCodeMessage(
  lang: UiLanguage,
  purpose: EmailCodeMessage,
  code: string,
  link?: string,
): { subject: string; sender: string; text: string; html: BrandedEmail } {
  const t = EMAIL_CODE_T[lang] ?? PL
  const html: BrandedEmail = {
    lang,
    logo: { src: emailLogoPath(lang), alt: t.logoAlt },
    preheader: t.preheader(code),
    title: t.title[purpose],
    intro: [t.hello, t.intro[purpose]],
    code,
    codeNote: t.codeNote,
    afterCode: link ? { button: { label: t.button, url: link }, note: t.linkNote } : undefined,
    outro: [t.outro[purpose], t.never],
    slogan: t.slogan,
    footerLines: t.footer,
  }
  const text =
    `${t.hello}\n\n${t.bodyCode[purpose](code)}` +
    (link ? `\n\n${t.bodyLink(link)}` : '') +
    `\n\n${purpose === 'join' ? `${t.codeNote} ${t.outro.join}` : t.bodyNote}\n\n${t.bodySign}\nkontakt@mojasuperksiegowa.pl`
  return { subject: t.subject[purpose], sender: t.sender, text, html }
}

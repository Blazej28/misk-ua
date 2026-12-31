'use client'

import type { ReactNode } from 'react'
import Image from 'next/image'
import Link from 'next/link'
import { useLanguage } from '@/components/language-provider'
import { COMPANY } from '@/lib/company/info'
import s from '@/components/public-site/site.module.css'

/**
 * Strona główna MiSK Україна (ua.misk.work) w trzech językach: uk (domyślny), ru, en.
 * Teksty są tu na sztywno (data-no-i18n), bo program tłumaczy napisy z polskiego,
 * a strona dla Ukrainy ma być od razu po ukraińsku, bez czekania na tłumaczenie.
 */
type Lang = 'uk' | 'ru' | 'en'

const T = {
  uk: {
    small: 'Моя Інтерактивна',
    big: 'Супер Бухгалтерка',
    nav: {
      all: 'Усі функції',
      features: 'Можливості',
      who: 'Для кого',
      contact: 'Контакти',
      login: 'Увійти',
      demo: 'Спробувати демо',
      register: 'Зареєструвати компанію',
    },
    label: 'Бухгалтерська програма онлайн · AI-асистентка · ФОП і ТОВ',
    h1a: 'MiSK – ваш',
    h1b: 'бізнес-портфель',
    h1c: '.',
    lead: 'Ваша Інтерактивна Супер Бухгалтерка, але передусім ваш бізнес-портфель: скільки заробляє фірма, скільки грошей на рахунках і що треба сплатити. MiSK поєднує бухгалтерське бюро та його клієнтів в одній програмі. Документи, рахунки, податки й терміни в одному місці, а MiSKA сама нагадує клієнтам, чого бракує. AI підказує, бухгалтер затверджує.',
    start: 'Зареєструвати компанію →',
    card: 'Ваш місяць у MiSK',
    cardSub: 'клієнт + бухгалтер',
    checks: [
      ['Податковий календар ФОП', ': єдиний податок, ЄСВ і військовий збір із сумами та термінами'],
      ['Ліміт групи ФОП', ' під контролем: програма попередить, коли дохід наближається до межі'],
      ['Фото чека чи рахунку', ' потрапляє в програму, AI його розпізнає'],
      ['Бракує документів', ': клієнт бачить список і сам їх додає'],
      ['Закриття місяця', ' затверджує бухгалтер, а не AI'],
    ],
    cardFoot: 'працює в браузері на комп’ютері й телефоні',
    facts: [
      ['ФОП 1–3', 'ліміти, єдиний податок, ЄСВ'],
      ['ПДВ 20/14/7/0', 'ставки та перевірка ЄДРПОУ/РНОКПП'],
      ['AI + бухгалтер', 'AI не проводить саме, затверджує людина'],
      ['UA · RU · EN', 'програма трьома мовами'],
    ],
    featTitle: 'Що вміє програма',
    featLead:
      'Клієнт додає документи, бухгалтер бачить усе в одній панелі, а MiSKA стежить, чого бракує, і нагадує замість вас.',
    features: [
      [
        'Бюро',
        'Панель бюро',
        'Усі клієнти в одній панелі: статуси місяця, терміни, повідомлення, облік часу та рентабельність кожного клієнта.',
      ],
      [
        'ФОП',
        'Податки ФОП',
        'Групи 1–3, єдиний податок і військовий збір, мінімальний ЄСВ, контроль річного ліміту доходу групи.',
      ],
      [
        'Документи',
        'Документи і фото',
        'Фото чеків, рахунків і договорів, розпізнавання AI, список документів, яких бракує, протоколи передачі документів.',
      ],
      [
        'Продажі',
        'Рахунки та пропозиції',
        'Рахунки, акти, комерційні пропозиції, прайс-лист, склад і проєкти. Податкові накладні (ЄРПН) готуються.',
      ],
      [
        'Зв’язок',
        'Повідомлення і MiSKA',
        'Повідомлення між клієнтом і бюро з файлами. З MiSKA можна говорити голосом, у чаті й у WhatsApp: «хто мені винен?», «що сьогодні?», «перевір контрагента». Без вашого «так» нічого не надсилає, кожну зміну можна скасувати.',
      ],
      [
        'Фінанси',
        'Гроші фірми',
        'Баланс місяця (продажі мінус витрати), каса, позики, рахунки фірми як у банку, прогноз грошей на 30, 60 і 90 днів і нагадування боржникам. Панель інвестора: усі ваші компанії на одному екрані. Оплати з виписки самі зараховуються до рахунків.',
      ],
      [
        'Пошта',
        'Пошта і календар',
        'Корпоративні скриньки e-mail у програмі. Біля вкладення MiSKA питає «Що з цим зробити?» і кладе документ у потрібне місце. Google Календар, печатки й підписи на PDF, візити й бронювання.',
      ],
      [
        'Мови',
        'Українська за замовчуванням',
        'Інтерфейс українською, російською та англійською. Рахунки й документи для податкової завжди українською.',
      ],
    ],
    whoTitle: 'Для кого',
    who: [
      [
        'Бухгалтерські бюро',
        'Бухгалтери і бюро',
        ['усі клієнти в одній панелі', 'нагадування клієнтам про документи', 'облік часу і рентабельність'],
      ],
      ['Підприємці', 'ФОП груп 1–3', ['податковий календар', 'ліміт групи під контролем', 'документи з телефону']],
      ['Компанії', 'Малі ТОВ', ['рахунки і документи', 'терміни ПДВ', 'зв’язок із бухгалтером']],
    ],
    price: 'Ціну встановлюємо індивідуально для кожного бюро та компанії.',
    contactTitle: 'Почніть сьогодні.',
    contactLead:
      'Зареєструйте компанію за кілька хвилин. Є запитання про впровадження? Напишіть нам або запитайте MiSKA в чаті.',
    contactEmail: 'питання і впровадження',
    free: 'безкоштовний старт',
    author: 'Розробник програми',
    links: 'Швидкі посилання',
    terms: 'Правила користування',
    privacy: 'Політика конфіденційності',
    tagline: 'MiSK – ваш бізнес-портфель: документи, податки ФОП, рахунки й зв’язок із бухгалтером з AI-асистенткою.',
  },
  ru: {
    small: 'Моя Інтерактивна',
    big: 'Супер Бухгалтерка',
    nav: {
      all: 'Все функции',
      features: 'Возможности',
      who: 'Для кого',
      contact: 'Контакты',
      login: 'Войти',
      demo: 'Попробовать демо',
      register: 'Зарегистрировать компанию',
    },
    label: 'Бухгалтерская программа онлайн · AI-ассистентка · ФЛП и ООО',
    h1a: 'MiSK – ваш',
    h1b: 'бизнес-портфель',
    h1c: '.',
    lead: 'Ваша Интерактивная Супер Бухгалтерка, но прежде всего ваш бизнес-портфель: сколько зарабатывает компания, сколько денег на счетах и что нужно оплатить. MiSK объединяет бухгалтерское бюро и его клиентов в одной программе. Документы, счета, налоги и сроки в одном месте, а MiSKA сама напоминает клиентам, чего не хватает. AI подсказывает, бухгалтер утверждает.',
    start: 'Зарегистрировать компанию →',
    card: 'Ваш месяц в MiSK',
    cardSub: 'клиент + бухгалтер',
    checks: [
      ['Налоговый календарь ФЛП', ': единый налог, ЕСВ и военный сбор с суммами и сроками'],
      ['Лимит группы ФЛП', ' под контролем: программа предупредит, когда доход приближается к границе'],
      ['Фото чека или счёта', ' попадает в программу, AI его распознаёт'],
      ['Не хватает документов', ': клиент видит список и сам их добавляет'],
      ['Закрытие месяца', ' утверждает бухгалтер, а не AI'],
    ],
    cardFoot: 'работает в браузере на компьютере и телефоне',
    facts: [
      ['ФЛП 1–3', 'лимиты, единый налог, ЕСВ'],
      ['НДС 20/14/7/0', 'ставки и проверка ЕДРПОУ/РНУКПН'],
      ['AI + бухгалтер', 'AI не проводит сам, утверждает человек'],
      ['UA · RU · EN', 'программа на трёх языках'],
    ],
    featTitle: 'Что умеет программа',
    featLead:
      'Клиент добавляет документы, бухгалтер видит всё в одной панели, а MiSKA следит, чего не хватает, и напоминает вместо вас.',
    features: [
      [
        'Бюро',
        'Панель бюро',
        'Все клиенты в одной панели: статусы месяца, сроки, сообщения, учёт времени и рентабельность каждого клиента.',
      ],
      [
        'ФЛП',
        'Налоги ФЛП',
        'Группы 1–3, единый налог и военный сбор, минимальный ЕСВ, контроль годового лимита дохода группы.',
      ],
      [
        'Документы',
        'Документы и фото',
        'Фото чеков, счетов и договоров, распознавание AI, список недостающих документов, протоколы передачи документов.',
      ],
      [
        'Продажи',
        'Счета и предложения',
        'Счета, акты, коммерческие предложения, прайс-лист, склад и проекты. Налоговые накладные (ЕРНН) готовятся.',
      ],
      [
        'Связь',
        'Сообщения и MiSKA',
        'Сообщения между клиентом и бюро с файлами. С MiSKA можно говорить голосом, в чате и в WhatsApp: «кто мне должен?», «что сегодня?», «проверь контрагента». Без вашего «да» ничего не отправляет, любое изменение можно отменить.',
      ],
      [
        'Финансы',
        'Деньги компании',
        'Баланс месяца (продажи минус расходы), касса, займы, счета компании как в банке, прогноз денег на 30, 60 и 90 дней и напоминания должникам. Панель инвестора: все ваши компании на одном экране. Оплаты из выписки сами засчитываются к счетам.',
      ],
      [
        'Почта',
        'Почта и календарь',
        'Корпоративные ящики e-mail в программе. У вложения MiSKA спрашивает «Что с этим сделать?» и кладёт документ в нужное место. Google Календарь, печати и подписи на PDF, визиты и бронирование.',
      ],
      [
        'Языки',
        'Украинский по умолчанию',
        'Интерфейс на украинском, русском и английском. Счета и документы для налоговой всегда на украинском.',
      ],
    ],
    whoTitle: 'Для кого',
    who: [
      [
        'Бухгалтерские бюро',
        'Бухгалтеры и бюро',
        ['все клиенты в одной панели', 'напоминания клиентам о документах', 'учёт времени и рентабельность'],
      ],
      [
        'Предприниматели',
        'ФЛП групп 1–3',
        ['налоговый календарь', 'лимит группы под контролем', 'документы с телефона'],
      ],
      ['Компании', 'Малые ООО', ['счета и документы', 'сроки НДС', 'связь с бухгалтером']],
    ],
    price: 'Цену определяем индивидуально для каждого бюро и компании.',
    contactTitle: 'Начните сегодня.',
    contactLead:
      'Зарегистрируйте компанию за несколько минут. Есть вопросы о внедрении? Напишите нам или спросите MiSKA в чате.',
    contactEmail: 'вопросы и внедрение',
    free: 'бесплатный старт',
    author: 'Разработчик программы',
    links: 'Быстрые ссылки',
    terms: 'Правила пользования',
    privacy: 'Политика конфиденциальности',
    tagline: 'MiSK – ваш бизнес-портфель: документы, налоги ФЛП, счета и связь с бухгалтером с AI-ассистенткой.',
  },
  en: {
    small: 'My Interactive',
    big: 'Super Accountant',
    nav: {
      all: 'All features',
      features: 'Features',
      who: 'Who it’s for',
      contact: 'Contact',
      login: 'Log in',
      demo: 'Try the demo',
      register: 'Register your company',
    },
    label: 'Online accounting software · AI assistant · Ukrainian sole traders (FOP) and LLCs',
    h1a: 'MiSK – your',
    h1b: 'business portfolio',
    h1c: '.',
    lead: 'Your Interactive Super Accountant, but above all your business portfolio: how much the company earns, how much is in the accounts and what needs to be paid. MiSK connects an accounting office and its clients in one app. Documents, invoices, taxes and deadlines in one place, and MiSKA reminds clients what is missing for you. AI suggests, the accountant approves.',
    start: 'Register your company →',
    card: 'Your month in MiSK',
    cardSub: 'client + accountant',
    checks: [
      ['FOP tax calendar', ': single tax, SSC (ЄСВ) and military levy with amounts and deadlines'],
      ['FOP group limit', ' under control: you get a warning when income gets close to the limit'],
      ['A photo of a receipt or invoice', ' goes straight into the app, AI reads it'],
      ['Missing documents', ': the client sees the list and adds them'],
      ['Month closing', ' is approved by the accountant, not by AI'],
    ],
    cardFoot: 'works in the browser on computer and phone',
    facts: [
      ['FOP 1–3', 'limits, single tax, SSC'],
      ['VAT 20/14/7/0', 'rates and EDRPOU/RNOKPP checks'],
      ['AI + accountant', 'AI never posts alone, a person approves'],
      ['UA · RU · EN', 'the app in three languages'],
    ],
    featTitle: 'What the app does',
    featLead:
      'The client adds documents, the accountant sees everything in one panel, and MiSKA tracks what is missing and sends the reminders for you.',
    features: [
      [
        'Office',
        'Office panel',
        'All clients in one panel: month statuses, deadlines, messages, time tracking and profitability per client.',
      ],
      ['FOP', 'FOP taxes', 'Groups 1–3, single tax and military levy, minimum SSC, annual group income limit.'],
      [
        'Documents',
        'Documents and photos',
        'Photos of receipts, invoices and contracts, AI recognition, list of missing documents, document handover protocols.',
      ],
      [
        'Sales',
        'Invoices and offers',
        'Invoices, acts, offers, price list, warehouse and projects. Tax invoices (ЄРПН) are coming.',
      ],
      [
        'Contact',
        'Messages and MiSKA',
        'Messages with files between client and office. Talk to MiSKA by voice, in chat or on WhatsApp: “who owes me?”, “what is due today?”, “check this contractor”. Nothing is sent without your “yes”, and every change can be undone.',
      ],
      [
        'Finance',
        'Company money',
        'Monthly balance (sales minus costs), cash desk, loans, company accounts like in a bank, a cash forecast for 30, 60 and 90 days and reminders to debtors. Investor panel: all your companies on one screen. Payments from statements settle invoices on their own.',
      ],
      [
        'Mail',
        'Mail and calendar',
        'Company e-mail inboxes inside the app. Next to an attachment MiSKA asks “What should I do with this?” and files the document in the right place. Google Calendar, stamps and signatures on PDFs, visits and bookings.',
      ],
      [
        'Languages',
        'Ukrainian by default',
        'Interface in Ukrainian, Russian and English. Invoices and tax documents are always in Ukrainian.',
      ],
    ],
    whoTitle: 'Who it’s for',
    who: [
      [
        'Accounting offices',
        'Accountants and offices',
        ['all clients in one panel', 'document reminders for clients', 'time tracking and profitability'],
      ],
      ['Sole traders', 'FOP groups 1–3', ['tax calendar', 'group limit under control', 'documents from your phone']],
      ['Companies', 'Small LLCs', ['invoices and documents', 'VAT deadlines', 'contact with the accountant']],
    ],
    price: 'Pricing is set individually for each office and company.',
    contactTitle: 'Start today.',
    contactLead:
      'Register your company in a few minutes. Questions about getting started? Write to us or ask MiSKA in the chat.',
    contactEmail: 'questions and onboarding',
    free: 'free start',
    author: 'Developer',
    links: 'Quick links',
    terms: 'Terms of use',
    privacy: 'Privacy policy',
    tagline:
      'MiSK – your business portfolio: documents, FOP taxes, invoices and contact with your accountant, with an AI assistant.',
  },
} as const

const LANGS: { code: Lang; short: string }[] = [
  { code: 'uk', short: 'UA' },
  { code: 'ru', short: 'RU' },
  { code: 'en', short: 'EN' },
]

/** `news` – sekcja „Новини” ze strony (HomeNews z lib/marketing/features.ts), wstawiana po funkcjach. */
export function LandingUa({ news }: { news?: ReactNode } = {}) {
  const { lang: uiLang, setLang } = useLanguage()
  const lang: Lang = uiLang === 'ru' || uiLang === 'en' ? uiLang : 'uk'
  const t = T[lang]

  return (
    <div data-no-i18n lang={lang} className={lang === 'en' ? undefined : s.cyr}>
      <header className={s.header}>
        <div className={s.wrap}>
          <Link href="/welcome" className={s.brand} aria-label="MiSK">
            <span className={s.brandImg}>
              <Image src="/images/logo.webp" alt="" fill sizes="40px" style={{ objectFit: 'cover' }} />
            </span>
            <span className={s.brandText}>
              <small>{t.small}</small>
              <b>{t.big}</b>
            </span>
          </Link>
          <nav className={s.nav} aria-label="Menu">
            <Link href="/funktsii" className={s.navHide}>
              {t.nav.features}
            </Link>
            <a href="#dla-kogo" className={s.navHide}>
              {t.nav.who}
            </a>
            <a href="#kontakt" className={s.navHide}>
              {t.nav.contact}
            </a>
            <span className={s.navHide} style={{ display: 'inline-flex', gap: 6 }}>
              {LANGS.map(l => (
                <button
                  key={l.code}
                  type="button"
                  onClick={() => setLang(l.code)}
                  aria-pressed={lang === l.code}
                  style={{
                    background: 'none',
                    border: 0,
                    cursor: 'pointer',
                    padding: '2px 4px',
                    font: 'inherit',
                    fontWeight: lang === l.code ? 700 : 400,
                    opacity: lang === l.code ? 1 : 0.6,
                    color: 'inherit',
                  }}
                >
                  {l.short}
                </button>
              ))}
            </span>
            <Link href="/login" className={s.navHide}>
              {t.nav.login}
            </Link>
            <Link href="/demo" className={`${s.btn} ${s.btnSm} ${s.btnLine} ${s.navHide}`}>
              {t.nav.demo}
            </Link>
            <Link href="/register" className={`${s.btn} ${s.btnSm}`}>
              {t.nav.register}
            </Link>
          </nav>
        </div>
      </header>

      <main>
        <section className={s.hero} aria-labelledby="hero-heading">
          <div className={`${s.wrap} ${s.heroGrid}`}>
            <div>
              <p className={s.label}>{t.label}</p>
              <h1 id="hero-heading">
                {t.h1a} <em>{t.h1b}</em>
                {t.h1c}
              </h1>
              <p className={s.lead}>{t.lead}</p>
              <div className={s.actions}>
                <Link href="/register" className={s.btn}>
                  {t.start}
                </Link>
                <Link href="/demo" className={`${s.btn} ${s.btnLine}`}>
                  {t.nav.demo}
                </Link>
                <Link href="/login" className={`${s.btn} ${s.btnLine}`}>
                  {t.nav.login}
                </Link>
              </div>
            </div>

            <aside className={s.card} aria-label={t.card}>
              <div className={s.cardHead}>
                <span className={s.mono}>
                  <span className={s.dot} aria-hidden="true" />
                  {t.card}
                </span>
                <span className={`${s.mono} ${s.muted}`}>{t.cardSub}</span>
              </div>
              <ul className={s.checks}>
                {t.checks.map(([b, rest]) => (
                  <li key={b}>
                    <span>
                      <strong>{b}</strong>
                      {rest}
                    </span>
                  </li>
                ))}
              </ul>
              <div className={`${s.cardFoot} ${s.mono}`}>{t.cardFoot}</div>
            </aside>
          </div>
        </section>

        <section className={s.strip} aria-label="MiSK">
          <div className={`${s.wrap} ${s.stripGrid}`}>
            {t.facts.map(([b, small]) => (
              <div key={b} className={s.fact}>
                <strong>{b}</strong>
                <span>{small}</span>
              </div>
            ))}
          </div>
        </section>

        <section className={s.section} id="funkcje" aria-labelledby="features-heading">
          <div className={s.wrap}>
            <div className={s.head}>
              <h2 id="features-heading">{t.featTitle}</h2>
              <p>{t.featLead}</p>
            </div>
            <div className={s.services}>
              {t.features.map(([label, title, text]) => (
                <article key={title} className={s.svc}>
                  <p className={s.label}>{label}</p>
                  <h3>{title}</h3>
                  <p>{text}</p>
                </article>
              ))}
            </div>
          </div>
        </section>

        {news}

        <section className={`${s.section} ${s.band}`} id="dla-kogo" aria-labelledby="who-heading">
          <div className={s.wrap}>
            <div className={s.head}>
              <h2 id="who-heading">{t.whoTitle}</h2>
              <p>{t.price}</p>
            </div>
            <div className={s.who}>
              {t.who.map(([label, title, items]) => (
                <article key={title} className={s.whoCard}>
                  <p className={s.label}>{label}</p>
                  <h3>{title}</h3>
                  <ul>
                    {items.map(i => (
                      <li key={i}>{i}</li>
                    ))}
                  </ul>
                  <Link href="/register" className={`${s.btn} ${s.btnLine} ${s.btnSm}`}>
                    {t.nav.register}
                  </Link>
                </article>
              ))}
            </div>
          </div>
        </section>

        <section className={`${s.section} ${s.contact}`} id="kontakt" aria-labelledby="contact-heading">
          <div className={`${s.wrap} ${s.contactGrid}`}>
            <div>
              <h2 id="contact-heading">{t.contactTitle}</h2>
              <p>{t.contactLead}</p>
            </div>
            <div className={s.reach}>
              <a className={s.reachRow} href={COMPANY.emailHref}>
                <span className={s.reachNumber}>{COMPANY.email}</span>
                <small>{t.contactEmail}</small>
              </a>
              <Link className={s.reachRow} href="/register">
                <span>{t.nav.register}</span>
                <small>{t.free}</small>
              </Link>
            </div>
          </div>
        </section>
      </main>

      <footer className={s.footer}>
        <div className={s.wrap}>
          <div className={s.cols}>
            <div>
              <Link href="/welcome" className={s.brand}>
                <span className={s.brandText}>
                  <small>{t.small}</small>
                  <b>{t.big}</b>
                </span>
              </Link>
              <p className={s.tagline}>{t.tagline}</p>
            </div>
            <div>
              <p className={s.label}>{t.author}</p>
              <p className={s.legal}>{COMPANY.name}</p>
            </div>
            <div>
              <p className={s.label}>{t.links}</p>
              <ul>
                <li>
                  <Link href="/funktsii">{t.nav.all}</Link>
                </li>
                <li>
                  <Link href="/login">{t.nav.login}</Link>
                </li>
                <li>
                  <Link href="/demo">{t.nav.demo}</Link>
                </li>
                <li>
                  <Link href="/register">{t.nav.register}</Link>
                </li>
                <li>
                  <Link href="/regulamin">{t.terms}</Link>
                </li>
                <li>
                  <Link href="/polityka-prywatnosci">{t.privacy}</Link>
                </li>
              </ul>
            </div>
          </div>
          <div className={s.bottom}>
            <span className={`${s.mono} ${s.muted}`}>© 2026 {COMPANY.name}</span>
            <span className={`${s.mono} ${s.muted}`}>
              <a href={COMPANY.emailHref}>{COMPANY.email}</a>
            </span>
          </div>
        </div>
      </footer>
    </div>
  )
}

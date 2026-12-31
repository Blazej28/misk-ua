'use client'

import { useLanguage } from '@/components/language-provider'

import { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { ArrowRight, Loader2, ShieldCheck } from 'lucide-react'
import { Input } from '@/components/ui/input'
import { useAuth } from '@/lib/auth'
import { DEMO_TTL_DAYS, isDemoKind, type DemoKind, demoKindText } from '@/lib/demo/kinds'
import { DemoKindPicker, enterDemoCompany } from '@/components/demo/demo-kind-picker'
import { DemoNeedsBox } from '@/components/demo/demo-needs-box'
import { matchNeeds } from '@/lib/demo/match'
import { rememberPersonalized } from '@/lib/demo/personalized-note'
import { VisitorChatWidget } from '@/components/visitor-chat/visitor-chat-widget'
import { cn } from '@/lib/utils'
import s from '@/components/public-site/site.module.css'
import { siteFonts } from '@/components/public-site/fonts'
import d from '@/components/demo/demo.module.css'
import { SiteHeader } from '@/components/public-site/site-header'
/** Teksty strony demo MiSK Україна (uk domyślny, ru, en). Strona ma data-no-i18n, więc nie przechodzi przez słownik z polskiego. */
const T = {
  uk: {
    realAs: 'Ви увійшли як',
    realAs2:
      'Нічого не потрібно заповнювати: демо відкриється одним кліком. Ваш обліковий запис і компанії залишаться без змін, а з демо ви повернетеся кнопкою «Повернутися до свого облікового запису».',
    backToAccount: 'Повернутися до свого облікового запису',
    backFail: 'Не вдалося повернутися. Увійдіть у свій обліковий запис.',
    login: 'Увійти',
    h1a: 'Подивіться MiSK',
    h1b: 'у такій компанії, як ваша',
    h1c: '.',
    lead: 'Оберіть демо і натисніть «Увійти в демо»: без реєстрації, пароля й анкети. За кілька секунд ви увійдете як власник: рахунки, банк, склад, податковий календар, працівники, авто і поліси. Ведете бухгалтерське бюро? Оберіть «Бухгалтерське бюро» і увійдіть як бухгалтер із трьома клієнтами.',
    step1: 'Оберіть демо',
    step2: 'Увійдіть без реєстрації',
    step2demo: 'Відкрити демо',
    chosen: 'Обране демо',
    chooseFirst: 'Спочатку оберіть демо',
    loggedAs: 'Ви увійшли в демо-акаунт як',
    loggedAs2: 'Обране демо додасться до вашого акаунта.',
    enter: 'Увійти в демо',
    backToApp: 'Повернутися до програми',
    consent1: 'Погоджуюся на зв’язок телефоном і e-mail щодо програми MiSK (',
    consentLink: 'політика конфіденційності',
    consent2: ').',
    needConsent: 'Позначте згоду на зв’язок або залиште поле контакту порожнім.',
    guestHint: (d: number) =>
      `Без створення акаунта, без пароля і без ваших даних: натискаєте і дивитеся програму на вигаданій компанії. Протягом ${d} днів ви повернетеся в демо в цьому самому браузері.`,
    contact: 'Хочете, щоб ми з вами зв’язалися? E-mail або телефон (необов’язково)',
    contactPh: 'напр. olena@firma.ua або 050 123 45 67',
    haveDemo: 'Уже маєте демо-акаунт з e-mail і паролем?',
    preparing: 'Готуємо демо-компанію…',
    noConn: 'Немає зв’язку. Спробуйте ще раз.',
    failed: 'Не вдалося запустити демо',
    safe: (d: number) =>
      `Нічого не надсилається насправді (e-mail, SMS і WhatsApp вимкнені). Демо-компанія зникає через ${d} днів без входу.`,
  },
  ru: {
    realAs: 'Вы вошли как',
    realAs2:
      'Ничего не нужно заполнять: демо откроется одним кликом. Ваш аккаунт и компании останутся без изменений, а из демо вы вернётесь кнопкой «Вернуться в свой аккаунт».',
    backToAccount: 'Вернуться в свой аккаунт',
    backFail: 'Не удалось вернуться. Войдите в свой аккаунт.',
    login: 'Войти',
    h1a: 'Посмотрите MiSK',
    h1b: 'в такой компании, как ваша',
    h1c: '.',
    lead: 'Выберите демо и нажмите «Войти в демо»: без регистрации, пароля и анкеты. Через несколько секунд вы войдёте как владелец: счета, банк, склад, налоговый календарь, работники, авто и полисы. Ведёте бухгалтерское бюро? Выберите «Бухгалтерское бюро» и войдите как бухгалтер с тремя клиентами.',
    step1: 'Выберите демо',
    step2: 'Войдите без регистрации',
    step2demo: 'Открыть демо',
    chosen: 'Выбранное демо',
    chooseFirst: 'Сначала выберите демо',
    loggedAs: 'Вы вошли в демо-аккаунт как',
    loggedAs2: 'Выбранное демо добавится к вашему аккаунту.',
    enter: 'Войти в демо',
    backToApp: 'Вернуться в программу',
    consent1: 'Согласен(-на) на связь по телефону и e-mail по поводу программы MiSK (',
    consentLink: 'политика конфиденциальности',
    consent2: ').',
    needConsent: 'Отметьте согласие на связь или оставьте поле контакта пустым.',
    guestHint: (d: number) =>
      `Без создания аккаунта, без пароля и без ваших данных: нажимаете и смотрите программу на вымышленной компании. В течение ${d} дней вы вернётесь в демо в этом же браузере.`,
    contact: 'Хотите, чтобы мы с вами связались? E-mail или телефон (необязательно)',
    contactPh: 'напр. olena@firma.ua или 050 123 45 67',
    haveDemo: 'Уже есть демо-аккаунт с e-mail и паролем?',
    preparing: 'Готовим демо-компанию…',
    noConn: 'Нет связи. Попробуйте ещё раз.',
    failed: 'Не удалось запустить демо',
    safe: (d: number) =>
      `Ничего не отправляется по-настоящему (e-mail, SMS и WhatsApp отключены). Демо-компания исчезает через ${d} дней без входа.`,
  },
  en: {
    realAs: 'You are logged in as',
    realAs2:
      'No need to fill anything in: the demo opens with one click. Your account and companies stay unchanged, and you come back from the demo with “Back to my account”.',
    backToAccount: 'Back to my account',
    backFail: 'Could not go back. Please log in to your account.',
    login: 'Log in',
    h1a: 'See MiSK',
    h1b: 'in a business like yours',
    h1c: '.',
    lead: 'Pick a demo and click “Enter the demo”: no sign-up, password or form. In a few seconds you are in as the owner: invoices, bank, stock, tax calendar, employees, vehicles and policies. Running an accounting firm? Pick “Accounting firm” and log in as the accountant with three clients.',
    step1: 'Choose a demo',
    step2: 'Enter without signing up',
    step2demo: 'Open the demo',
    chosen: 'Selected demo',
    chooseFirst: 'Choose a demo first',
    loggedAs: 'You are logged in to a demo account as',
    loggedAs2: 'The selected demo will be added to your account.',
    enter: 'Enter the demo',
    backToApp: 'Back to the app',
    consent1: 'I agree to be contacted by phone and e-mail about MiSK (',
    consentLink: 'privacy policy',
    consent2: ').',
    needConsent: 'Tick the consent to be contacted or leave the contact field empty.',
    guestHint: (d: number) =>
      `No account, no password, no personal data: just click and look around in a fictional company. For ${d} days you can come back to the demo in this browser.`,
    contact: 'Would you like us to contact you? E-mail or phone (optional)',
    contactPh: 'e.g. olena@firma.ua or 050 123 45 67',
    haveDemo: 'Already have a demo account with e-mail and password?',
    preparing: 'Preparing your demo company…',
    noConn: 'No connection. Please try again.',
    failed: 'Could not start the demo',
    safe: (d: number) =>
      `Nothing is really sent (e-mail, SMS and WhatsApp are off). The demo company disappears after ${d} days without logging in.`,
  },
}

export default function DemoPage() {
  const { lang: uiLang } = useLanguage()
  const lang = uiLang === 'ru' || uiLang === 'en' ? uiLang : 'uk'
  const t = T[lang]
  const { currentUser, isLoading } = useAuth()
  const [kind, setKind] = useState<DemoKind | null>(null)
  // Dobrowolny kontakt (e-mail albo telefon); demo otwiera się bez niego
  const [contact, setContact] = useState('')
  const [consent, setConsent] = useState(false)
  // „Czym się zajmujesz?”: opis dobiera branżę, funkcje i pakiet; `matched` = opis, dla którego pokazujemy wynik
  const [needs, setNeeds] = useState('')
  const [matched, setMatched] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const formRef = useRef<HTMLDivElement>(null)

  const loggedDemo = !isLoading && !!currentUser?.is_demo
  // Osoba zalogowana na prawdziwym koncie (np. protokolant, księgowa): demo jednym kliknięciem, bez formularza
  const loggedReal = !isLoading && !!currentUser && !currentUser.is_demo && !currentUser.preview_by
  // W demo otwartym z prawdziwego konta: do kogo wrócić
  const [returnTo, setReturnTo] = useState<string | null>(null)
  useEffect(() => {
    if (!loggedDemo) return
    fetch('/api/demo/return', { cache: 'no-store' })
      .then(r => r.json())
      .then(j => setReturnTo(j.available ? j.name || '' : null))
      .catch(() => setReturnTo(null))
  }, [loggedDemo])
  const title = kind ? demoKindText(kind, lang).title : null

  // Link z wybraną branżą, np. /demo?branza=produkcja (do wysłania konkretnej firmie)
  useEffect(() => {
    const b = new URLSearchParams(window.location.search).get('branza')
    if (isDemoKind(b)) setKind(b)
  }, [])

  // Na telefonie formularz jest pod kartami: po pierwszym wyborze przewijamy do niego
  // (nie po „Dopasuj demo”: tam przycisk wejścia jest od razu pod wynikiem)
  const scrolled = useRef(false)
  useEffect(() => {
    if (!kind || scrolled.current) return
    scrolled.current = true
    if (window.matchMedia('(max-width: 999px)').matches) {
      requestAnimationFrame(() => formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }))
    }
  }, [kind])

  const matchFromNeeds = () => {
    const text = needs.trim()
    const k = matchNeeds(text).kind?.kind ?? null
    setMatched(text)
    setError(null)
    if (k) {
      scrolled.current = true
      setKind(k)
    }
  }

  /**
   * Opis zapisujemy w demo zaraz po jego utworzeniu (sesja jest już demo): włącza pasujące funkcje i trafia do leada.
   * Nieudany zapis nie blokuje wejścia.
   */
  const openDemo = async (userId: string, companyId: string, accountant: boolean) => {
    const text = needs.trim()
    if (text) {
      // W demo biura firmy klientów mają swoje branże, więc funkcji z opisu biura w nich nie włączamy
      const features = accountant ? [] : matchNeeds(text).features.map(f => f.id)
      const r = await fetch('/api/demo/personalize', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ company_id: companyId, needs: text, features, missing: [] }),
        signal: AbortSignal.timeout(10_000),
      }).catch(() => null)
      if (r?.ok) rememberPersonalized(companyId, { features, missing: [], color: null, needs: text })
    }
    enterDemoCompany(userId, companyId, accountant)
  }

  // Demo bez rejestracji: anonimowe konto demo i od razu wejście (POST /api/demo/guest)
  const start = async (e?: React.FormEvent) => {
    e?.preventDefault()
    setError(null)
    if (!kind) return setError(t.chooseFirst)
    if (contact.trim() && !consent) return setError(t.needConsent)
    setBusy(true)
    try {
      const r = await fetch('/api/demo/guest', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ kind, contact: contact.trim() || undefined, consent, needs: needs.trim() || undefined }),
      })
      const j = await r.json().catch(() => ({}))
      if (!r.ok || !j.success || !j.companyId || !j.userId) {
        setError(j.error ?? t.failed)
        setBusy(false)
        return
      }
      // Pełne przejście strony: program wczyta sesję demo z ciasteczka
      await openDemo(j.userId, j.companyId, j.accountant === true)
    } catch {
      setError(t.noConn)
      setBusy(false)
    }
  }

  const enterLogged = async () => {
    if (!kind) return setError(t.chooseFirst)
    setBusy(true)
    setError(null)
    try {
      const r = await fetch('/api/demo/enter', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ kind }),
      })
      const j = await r.json().catch(() => ({}))
      if (!r.ok || !j.companyId || !j.demoUserId) {
        setError(j.error ?? t.failed)
        setBusy(false)
        return
      }
      await openDemo(j.demoUserId, j.companyId, j.accountant === true)
    } catch {
      setError(t.noConn)
      setBusy(false)
    }
  }

  const backToAccount = async () => {
    setBusy(true)
    const r = await fetch('/api/demo/return', { method: 'POST' }).catch(() => null)
    if (!r?.ok) {
      setBusy(false)
      return setError(t.backFail)
    }
    window.location.href = '/'
  }

  const addDemo = async () => {
    if (!kind || !currentUser) return setError(t.chooseFirst)
    setBusy(true)
    setError(null)
    const r = await fetch('/api/demo/add', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ kind }),
    })
    const j = await r.json().catch(() => ({}))
    if (!r.ok || !j.companyId) {
      setError(j.error ?? t.failed)
      setBusy(false)
      return
    }
    await openDemo(currentUser.id, j.companyId, j.accountant === true)
  }

  return (
    <div className={cn(s.page, siteFonts, d.light, lang !== 'en' && s.cyr)} data-no-i18n lang={lang}>
      <SiteHeader />

      <main className={s.wrap}>
        <section className={d.hero} aria-labelledby="demo-heading">
          <h1 id="demo-heading">
            {t.h1a} <em>{t.h1b}</em>
            {t.h1c}
          </h1>
          <p className={d.lead}>{t.lead}</p>
        </section>

        <DemoNeedsBox
          value={needs}
          onChange={setNeeds}
          matched={matched}
          onMatch={matchFromNeeds}
          kind={kind}
          busy={busy || isLoading}
          error={error}
          onEnter={() => void (loggedReal ? enterLogged() : loggedDemo ? addDemo() : start())}
        />

        <div className={d.layout}>
          <section aria-labelledby="step-1">
            <div className={d.colTitle}>
              <b>01</b>
              <h2 id="step-1">{t.step1}</h2>
            </div>
            <DemoKindPicker
              value={kind}
              onChange={k => {
                setKind(k)
                setError(null)
              }}
              disabled={busy}
            />
          </section>

          <section ref={formRef} className={d.formCard} aria-labelledby="step-2">
            <div className={d.colTitle}>
              <b>02</b>
              <h2 id="step-2">{loggedDemo || loggedReal ? t.step2demo : t.step2}</h2>
            </div>
            {isLoading ? (
              <div className={d.stack}>
                <Loader2 className="animate-spin" />
              </div>
            ) : loggedReal ? (
              <div className={d.stack}>
                <div className={cn(d.chosen, !kind && d.chosenEmpty)}>
                  {title ? (
                    <span>
                      {t.chosen}: <b>{title}</b>
                    </span>
                  ) : (
                    <span>{t.chooseFirst}</span>
                  )}
                </div>
                <p className={d.hint}>
                  {t.realAs} <b>{currentUser!.name || currentUser!.email}</b> ({currentUser!.email}). {t.realAs2}
                </p>
                {error && <p className={d.error}>{error}</p>}
                <button type="button" className={d.submit} onClick={enterLogged} disabled={busy || !kind}>
                  {busy ? <Loader2 className="animate-spin" /> : null}
                  {busy ? t.preparing : title ? `${t.enter}: ${title}` : t.enter}
                  {!busy && <ArrowRight />}
                </button>
                <Link href="/" className={d.secondary}>
                  {t.backToApp}
                </Link>
              </div>
            ) : loggedDemo ? (
              <div className={d.stack}>
                <div className={cn(d.chosen, !kind && d.chosenEmpty)}>
                  {title ? (
                    <span>
                      {t.chosen}: <b>{title}</b>
                    </span>
                  ) : (
                    <span>{t.chooseFirst}</span>
                  )}
                </div>
                <p className={d.hint}>
                  {t.loggedAs} <b>{currentUser!.name}</b>. {t.loggedAs2}
                </p>
                {error && <p className={d.error}>{error}</p>}
                <button type="button" className={d.submit} onClick={addDemo} disabled={busy || !kind}>
                  {busy ? <Loader2 className="animate-spin" /> : null}
                  {title ? `${t.enter}: ${title}` : t.enter} {!busy && <ArrowRight />}
                </button>
                {returnTo !== null ? (
                  <button type="button" className={d.secondary} onClick={backToAccount} disabled={busy}>
                    {t.backToAccount}
                    {returnTo ? ` (${returnTo})` : ''}
                  </button>
                ) : (
                  <Link href="/client" className={d.secondary}>
                    {t.backToApp}
                  </Link>
                )}
              </div>
            ) : (
              <form onSubmit={start}>
                <div className={cn(d.chosen, !kind && d.chosenEmpty)}>
                  {title ? (
                    <span>
                      {t.chosen}: <b>{title}</b>
                    </span>
                  ) : (
                    <span>{t.chooseFirst}</span>
                  )}
                </div>
                <p className={d.hint}>{t.guestHint(DEMO_TTL_DAYS)}</p>
                {error && (
                  <p className={d.error} role="alert">
                    {error}
                  </p>
                )}
                <button type="submit" className={d.submit} disabled={busy || !kind}>
                  {busy ? <Loader2 className="animate-spin" /> : null}
                  {busy ? t.preparing : title ? `${t.enter}: ${title}` : t.enter}
                  {!busy && <ArrowRight />}
                </button>
                <div className={d.field}>
                  <label htmlFor="d-contact">{t.contact}</label>
                  <Input
                    id="d-contact"
                    className={d.input}
                    value={contact}
                    onChange={e => setContact(e.target.value)}
                    autoComplete="email"
                    placeholder={t.contactPh}
                  />
                </div>
                {contact.trim() && (
                  <label className={d.consent}>
                    <input type="checkbox" checked={consent} onChange={e => setConsent(e.target.checked)} />
                    <span>
                      {t.consent1}
                      <Link
                        href="/polityka-prywatnosci"
                        className="underline"
                        style={{ color: 'var(--site-accent)' }}
                        target="_blank"
                      >
                        {t.consentLink}
                      </Link>
                      {t.consent2}
                    </span>
                  </label>
                )}
                <p className={d.hint}>
                  {t.haveDemo}{' '}
                  <Link href="/login?next=/demo" className="font-semibold underline">
                    {t.login}
                  </Link>
                </p>
              </form>
            )}
            <p className={d.safe}>
              <ShieldCheck />
              <span>{t.safe(DEMO_TTL_DAYS)}</span>
            </p>
          </section>
        </div>
      </main>

      <VisitorChatWidget />
    </div>
  )
}

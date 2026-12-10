'use client'

import { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import Image from 'next/image'
import { useRouter } from 'next/navigation'
import { ArrowLeft, ArrowRight, Loader2, ShieldCheck } from 'lucide-react'
import { Input } from '@/components/ui/input'
import { useAuth } from '@/lib/auth'
import { DEMO_TTL_DAYS, demoKindText, type DemoKind } from '@/lib/demo/kinds'
import { useLanguage } from '@/components/language-provider'
import { DemoKindPicker, enterDemoCompany } from '@/components/demo/demo-kind-picker'
import { VisitorChatWidget } from '@/components/visitor-chat/visitor-chat-widget'
import { cn } from '@/lib/utils'
import s from '@/components/public-site/site.module.css'
import { siteFonts } from '@/components/public-site/fonts'
import d from '@/components/demo/demo.module.css'

/** Teksty strony demo MiSK Україна (uk domyślny, ru, en). Strona ma data-no-i18n, więc nie przechodzi przez słownik z polskiego. */
const T = {
  uk: {
    realAs: 'Ви увійшли як', realAs2: 'Нічого не потрібно заповнювати: демо відкриється одним кліком. Ваш обліковий запис і компанії залишаться без змін, а з демо ви повернетеся кнопкою «Повернутися до свого облікового запису».',
    myApp: 'Моя програма', backToAccount: 'Повернутися до свого облікового запису', backFail: 'Не вдалося повернутися. Увійдіть у свій обліковий запис.',
    back: 'Назад', home: 'Головна', login: 'Увійти', small: 'Моя Інтерактивна', big: 'Супер Бухгалтерка',
    h1a: 'Подивіться MiSK', h1b: 'у такій компанії, як ваша', h1c: '.',
    lead: 'Оберіть демо, залиште контакт і за кілька секунд увійдете як власник: рахунки, банк, склад, податковий календар, працівники, авто і поліси. Ведете бухгалтерське бюро? Оберіть «Бухгалтерське бюро» і увійдіть як бухгалтер із трьома клієнтами.',
    step1: 'Оберіть демо', step2: 'Залиште контакт і увійдіть', step2demo: 'Відкрити демо',
    chosen: 'Обране демо', chooseFirst: 'Спочатку оберіть демо',
    loggedAs: 'Ви увійшли в демо-акаунт як', loggedAs2: 'Обране демо додасться до вашого акаунта.',
    enter: 'Увійти в демо', backToApp: 'Повернутися до програми',
    name: 'Ім’я та прізвище', email: 'E-mail', phone: 'Телефон', phonePh: '50 123 45 67', company: 'Компанія (необов’язково)', pass: 'Пароль (мін. 8 символів)',
    hint: 'З цим e-mail і паролем ви повернетеся в демо через звичайний вхід.',
    consent1: 'Погоджуюся на зв’язок телефоном і e-mail щодо програми MiSK (', consentLink: 'політика конфіденційності', consent2: ').',
    preparing: 'Готуємо демо-компанію…', noConn: 'Немає зв’язку. Спробуйте ще раз.', failed: 'Не вдалося запустити демо',
    safe: (d: number) => `Нічого не надсилається насправді (e-mail, SMS і WhatsApp вимкнені). Демо-компанія зникає через ${d} днів без входу.`,
  },
  ru: {
    realAs: 'Вы вошли как', realAs2: 'Ничего не нужно заполнять: демо откроется одним кликом. Ваш аккаунт и компании останутся без изменений, а из демо вы вернётесь кнопкой «Вернуться в свой аккаунт».',
    myApp: 'Моя программа', backToAccount: 'Вернуться в свой аккаунт', backFail: 'Не удалось вернуться. Войдите в свой аккаунт.',
    back: 'Назад', home: 'Главная', login: 'Войти', small: 'Моя Інтерактивна', big: 'Супер Бухгалтерка',
    h1a: 'Посмотрите MiSK', h1b: 'в такой компании, как ваша', h1c: '.',
    lead: 'Выберите демо, оставьте контакт и через несколько секунд войдёте как владелец: счета, банк, склад, налоговый календарь, работники, авто и полисы. Ведёте бухгалтерское бюро? Выберите «Бухгалтерское бюро» и войдите как бухгалтер с тремя клиентами.',
    step1: 'Выберите демо', step2: 'Оставьте контакт и войдите', step2demo: 'Открыть демо',
    chosen: 'Выбранное демо', chooseFirst: 'Сначала выберите демо',
    loggedAs: 'Вы вошли в демо-аккаунт как', loggedAs2: 'Выбранное демо добавится к вашему аккаунту.',
    enter: 'Войти в демо', backToApp: 'Вернуться в программу',
    name: 'Имя и фамилия', email: 'E-mail', phone: 'Телефон', phonePh: '50 123 45 67', company: 'Компания (необязательно)', pass: 'Пароль (мин. 8 символов)',
    hint: 'С этим e-mail и паролем вы вернётесь в демо через обычный вход.',
    consent1: 'Согласен(-на) на связь по телефону и e-mail по поводу программы MiSK (', consentLink: 'политика конфиденциальности', consent2: ').',
    preparing: 'Готовим демо-компанию…', noConn: 'Нет связи. Попробуйте ещё раз.', failed: 'Не удалось запустить демо',
    safe: (d: number) => `Ничего не отправляется по-настоящему (e-mail, SMS и WhatsApp отключены). Демо-компания исчезает через ${d} дней без входа.`,
  },
  en: {
    realAs: 'You are logged in as', realAs2: 'No need to fill anything in: the demo opens with one click. Your account and companies stay unchanged, and you come back from the demo with “Back to my account”.',
    myApp: 'My app', backToAccount: 'Back to my account', backFail: 'Could not go back. Please log in to your account.',
    back: 'Back', home: 'Home', login: 'Log in', small: 'Моя Інтерактивна', big: 'Супер Бухгалтерка',
    h1a: 'See MiSK', h1b: 'in a business like yours', h1c: '.',
    lead: 'Pick a demo, leave your contact details and in a few seconds you are in as the owner: invoices, bank, stock, tax calendar, employees, vehicles and policies. Running an accounting firm? Pick “Accounting firm” and log in as the accountant with three clients.',
    step1: 'Choose a demo', step2: 'Leave your details and log in', step2demo: 'Open the demo',
    chosen: 'Selected demo', chooseFirst: 'Choose a demo first',
    loggedAs: 'You are logged in to a demo account as', loggedAs2: 'The selected demo will be added to your account.',
    enter: 'Enter the demo', backToApp: 'Back to the app',
    name: 'Full name', email: 'E-mail', phone: 'Phone', phonePh: '50 123 45 67', company: 'Company (optional)', pass: 'Password (min. 8 characters)',
    hint: 'Use this e-mail and password to come back to the demo through the normal login.',
    consent1: 'I agree to be contacted by phone and e-mail about MiSK (', consentLink: 'privacy policy', consent2: ').',
    preparing: 'Preparing your demo company…', noConn: 'No connection. Please try again.', failed: 'Could not start the demo',
    safe: (d: number) => `Nothing is really sent (e-mail, SMS and WhatsApp are off). The demo company disappears after ${d} days without logging in.`,
  },
}

export default function DemoPage() {
  const { lang: uiLang } = useLanguage()
  const lang = uiLang === 'ru' || uiLang === 'en' ? uiLang : 'uk'
  const t = T[lang]
  const router = useRouter()
  const { currentUser, login, isLoading } = useAuth()
  const [kind, setKind] = useState<DemoKind | null>(null)
  const [form, setForm] = useState({ name: '', email: '', phone: '', password: '', companyName: '' })
  const [consent, setConsent] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [emailTaken, setEmailTaken] = useState(false)
  const formRef = useRef<HTMLDivElement>(null)
  const set = (k: keyof typeof form, v: string) => setForm(f => ({ ...f, [k]: v }))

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

  const back = () => (window.history.length > 1 ? router.back() : router.push('/welcome'))

  // Na telefonie formularz jest pod kartami: po pierwszym wyborze przewijamy do niego
  const scrolled = useRef(false)
  useEffect(() => {
    if (!kind || scrolled.current) return
    scrolled.current = true
    if (window.matchMedia('(max-width: 999px)').matches) {
      requestAnimationFrame(() => formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }))
    }
  }, [kind])

  const start = async (e?: React.FormEvent) => {
    e?.preventDefault()
    setError(null)
    setEmailTaken(false)
    if (!kind) return setError(t.chooseFirst)
    setBusy(true)
    try {
      const r = await fetch('/api/demo/start', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...form, kind, consent }),
      })
      const j = await r.json().catch(() => ({}))
      if (!r.ok || !j.success) {
        setEmailTaken(j.code === 'email_taken')
        setError(j.error ?? t.failed)
        setBusy(false)
        return
      }
      // Logowanie tym samym hasłem: zapisuje sesję w aplikacji tak jak zwykłe logowanie
      await login(form.email, form.password, '30d')
      enterDemoCompany(j.user.id, j.companyId, j.accountant === true)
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
      const r = await fetch('/api/demo/enter', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ kind }) })
      const j = await r.json().catch(() => ({}))
      if (!r.ok || !j.companyId || !j.demoUserId) {
        setError(j.error ?? t.failed)
        setBusy(false)
        return
      }
      enterDemoCompany(j.demoUserId, j.companyId, j.accountant === true)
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
    const r = await fetch('/api/demo/add', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ kind }) })
    const j = await r.json().catch(() => ({}))
    if (!r.ok || !j.companyId) {
      setError(j.error ?? t.failed)
      setBusy(false)
      return
    }
    enterDemoCompany(currentUser.id, j.companyId, j.accountant === true)
  }

  return (
    <div className={cn(s.page, siteFonts, d.light, lang !== 'en' && s.cyr)} data-no-i18n lang={lang}>
      <header className={s.header}>
        <div className={s.wrap}>
          <div className={d.headLeft}>
            <button type="button" onClick={back} className={d.back} aria-label={t.back}>
              <ArrowLeft /> <span>{t.back}</span>
            </button>
            <Link href="/welcome" className={s.brand} aria-label="MiSK">
              <span className={d.avatar}>
                <Image src="/images/miska-avatar.webp" alt="" fill sizes="42px" style={{ objectFit: 'cover' }} priority />
              </span>
              <span className={s.brandText}>
                <small>{t.small}</small>
                <b>{t.big}</b>
              </span>
            </Link>
          </div>
          <nav className={s.nav} aria-label="Menu">
            <Link href="/welcome" className={s.navHide}>
              {t.home}
            </Link>
            {loggedReal ? (
              <Link href="/" className={`${s.btn} ${s.btnSm} ${s.btnLine} ${d.nowrap}`}>
                {t.myApp}
              </Link>
            ) : (
              <Link href="/login" className={`${s.btn} ${s.btnSm} ${s.btnLine} ${d.nowrap}`}>
                {t.login}
              </Link>
            )}
          </nav>
        </div>
      </header>

      <main className={s.wrap}>
        <section className={d.hero} aria-labelledby="demo-heading">
          <h1 id="demo-heading">
            {t.h1a} <em>{t.h1b}</em>{t.h1c}
          </h1>
          <p className={d.lead}>{t.lead}</p>
        </section>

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
                <div className={cn(d.chosen, !kind && d.chosenEmpty)}>{title ? <span>{t.chosen}: <b>{title}</b></span> : <span>{t.chooseFirst}</span>}</div>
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
                <div className={cn(d.chosen, !kind && d.chosenEmpty)}>{title ? <span>{t.chosen}: <b>{title}</b></span> : <span>{t.chooseFirst}</span>}</div>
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
                    {t.backToAccount}{returnTo ? ` (${returnTo})` : ''}
                  </button>
                ) : (
                  <Link href="/client" className={d.secondary}>
                    {t.backToApp}
                  </Link>
                )}
              </div>
            ) : (
              <form onSubmit={start}>
                <div className={cn(d.chosen, !kind && d.chosenEmpty)}>{title ? <span>{t.chosen}: <b>{title}</b></span> : <span>{t.chooseFirst}</span>}</div>
                <div className={d.field}>
                  <label htmlFor="d-name">{t.name}</label>
                  <Input id="d-name" className={d.input} value={form.name} onChange={e => set('name', e.target.value)} autoComplete="name" required />
                </div>
                <div className={d.row2}>
                  <div className={d.field}>
                    <label htmlFor="d-email">{t.email}</label>
                    <Input id="d-email" className={d.input} type="email" value={form.email} onChange={e => set('email', e.target.value)} autoComplete="email" required />
                  </div>
                  <div className={d.field}>
                    <label htmlFor="d-phone">{t.phone}</label>
                    <Input id="d-phone" className={d.input} type="tel" value={form.phone} onChange={e => set('phone', e.target.value)} autoComplete="tel" placeholder={t.phonePh} required />
                  </div>
                </div>
                <div className={d.row2}>
                  <div className={d.field}>
                    <label htmlFor="d-company">{t.company}</label>
                    <Input id="d-company" className={d.input} value={form.companyName} onChange={e => set('companyName', e.target.value)} autoComplete="organization" />
                  </div>
                  <div className={d.field}>
                    <label htmlFor="d-pass">{t.pass}</label>
                    <Input id="d-pass" className={d.input} type="password" value={form.password} onChange={e => set('password', e.target.value)} autoComplete="new-password" minLength={8} required />
                  </div>
                </div>
                <p className={d.hint}>{t.hint}</p>
                <label className={d.consent}>
                  <input type="checkbox" checked={consent} onChange={e => setConsent(e.target.checked)} required />
                  <span>
                    {t.consent1}
                    <Link href="/polityka-prywatnosci" className="underline" style={{ color: 'var(--site-accent)' }} target="_blank">
                      {t.consentLink}
                    </Link>
                    {t.consent2}
                  </span>
                </label>
                {error && (
                  <p className={d.error}>
                    {error}{' '}
                    {emailTaken && (
                      <Link href="/login?next=/demo" className="font-semibold underline">
                        {t.login}
                      </Link>
                    )}
                  </p>
                )}
                <button type="submit" className={d.submit} disabled={busy}>
                  {busy ? <Loader2 className="animate-spin" /> : null}
                  {busy ? t.preparing : title ? `${t.enter}: ${title}` : t.enter}
                  {!busy && <ArrowRight />}
                </button>
              </form>
            )}
            <p className={d.safe}>
              <ShieldCheck />
              <span>
                {t.safe(DEMO_TTL_DAYS)}
              </span>
            </p>
          </section>
        </div>
      </main>

      <VisitorChatWidget />
    </div>
  )
}

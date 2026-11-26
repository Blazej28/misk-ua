'use client'

import { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import Image from 'next/image'
import { ArrowRight, Loader2, MailX, RotateCcw, ShieldCheck, UserRound } from 'lucide-react'
import { Input } from '@/components/ui/input'
import { useAuth } from '@/lib/auth'
import { DEMO_INFO, DEMO_TTL_DAYS, type DemoKind } from '@/lib/demo/kinds'
import { DemoKindPicker, enterDemoCompany } from '@/components/demo/demo-kind-picker'
import { cn } from '@/lib/utils'
import s from '@/components/public-site/site.module.css'
import { siteFonts } from '@/components/public-site/fonts'
import d from '@/components/demo/demo.module.css'

export default function DemoPage() {
  const { currentUser, login, isLoading } = useAuth()
  const [kind, setKind] = useState<DemoKind | null>(null)
  const [form, setForm] = useState({ name: '', email: '', phone: '', password: '', companyName: '' })
  const [consent, setConsent] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [emailTaken, setEmailTaken] = useState(false)
  const formRef = useRef<HTMLDivElement>(null)
  const nameRef = useRef<HTMLInputElement>(null)
  const set = (k: keyof typeof form, v: string) => setForm(f => ({ ...f, [k]: v }))

  const loggedDemo = !isLoading && !!currentUser?.is_demo

  /** Po wyborze: formularz pokazuje się pod kartami i przewijamy do niego. */
  const showForm = (focus: boolean) => {
    requestAnimationFrame(() => {
      formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
      if (focus) setTimeout(() => nameRef.current?.focus({ preventScroll: true }), 350)
    })
  }
  const choose = (k: DemoKind) => {
    setKind(k)
    setError(null)
  }

  // Pierwszy wybór: formularz pojawia się dopiero po renderze, więc przewijamy, gdy już jest
  const scrolled = useRef(false)
  useEffect(() => {
    if (kind && !scrolled.current) {
      scrolled.current = true
      showForm(false)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kind])

  const start = async (e?: React.FormEvent) => {
    e?.preventDefault()
    setError(null)
    setEmailTaken(false)
    if (!kind) return setError('Wybierz, które demo chcesz zobaczyć.')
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
        setError(j.error ?? 'Nie udało się uruchomić demo')
        setBusy(false)
        return
      }
      // Logowanie tym samym hasłem: zapisuje sesję w aplikacji tak jak zwykłe logowanie
      await login(form.email, form.password, '30d')
      enterDemoCompany(j.user.id, j.companyId)
    } catch {
      setError('Brak połączenia. Spróbuj ponownie.')
      setBusy(false)
    }
  }

  const addDemo = async (k: DemoKind | null = kind) => {
    if (!k || !currentUser) return
    setBusy(true)
    setError(null)
    const r = await fetch('/api/demo/add', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ kind: k }) })
    const j = await r.json().catch(() => ({}))
    if (!r.ok || !j.companyId) {
      setError(j.error ?? 'Nie udało się przygotować demo')
      setBusy(false)
      return
    }
    enterDemoCompany(currentUser.id, j.companyId)
  }

  /** „Wejdź do dema” na karcie: zalogowany w demo wchodzi od razu, nowa osoba przechodzi do formularza. */
  const enter = (k: DemoKind) => {
    setKind(k)
    if (loggedDemo) return void addDemo(k)
    const f = form
    if (f.name && f.email && f.phone && f.password.length >= 8 && consent) return void start()
    showForm(true)
  }

  const fieldCls = cn(d.input)

  return (
    <div className={cn(s.page, siteFonts, d.light)}>
      <header className={s.header}>
        <div className={s.wrap}>
          <Link href="/welcome" className={s.brand} aria-label="MiSKA, strona główna">
            <span className={d.avatar}>
              <Image src="/images/miska-avatar.png" alt="" fill sizes="42px" style={{ objectFit: 'cover' }} priority />
            </span>
            <span className={s.brandText}>
              <small>Moja Interaktywna</small>
              <b>Super Księgowa</b>
            </span>
          </Link>
          <nav className={s.nav} aria-label="Nawigacja">
            <Link href="/welcome" className={s.navHide}>
              Strona główna
            </Link>
            <Link href="/login" className={`${s.btn} ${s.btnSm} ${s.btnLine}`}>
              Zaloguj się
            </Link>
          </nav>
        </div>
      </header>

      <main className={s.wrap}>
        <section className={d.hero} aria-labelledby="demo-heading">
          <p className={s.label}>Demo · bez karty · bez instalacji</p>
          <h1 id="demo-heading">
            Zobacz MiSKA
            <br />
            <em>na firmie</em> takiej jak Twoja.
          </h1>
          <p className={d.lead}>
            Wybierz branżę, a w kilka sekund przygotujemy firmę z fakturami, wyciągiem z banku, magazynem, ofertami, pracownikami i polisami. Wchodzisz jako
            właściciel i klikasz wszystko.
          </p>
          <div className={d.trust}>
            <span>
              <UserRound /> Pełny dostęp właściciela
            </span>
            <span>
              <MailX /> Nic nie jest wysyłane naprawdę
            </span>
            <span>
              <RotateCcw /> Reset jednym kliknięciem
            </span>
          </div>
        </section>

        <section aria-labelledby="step-1">
          <div className={d.step}>
            <b>01</b>
            <h2 id="step-1">Wybierz branżę</h2>
          </div>
          <DemoKindPicker value={kind} onChange={choose} onEnter={enter} disabled={busy} busy={busy} />
        </section>

        {kind && (
          <div ref={formRef} className={d.formCard} aria-labelledby="step-2">
            {loggedDemo ? (
              <div className="space-y-4">
                <div className={d.step}>
                  <b>02</b>
                  <h2 id="step-2">Otwórz demo</h2>
                </div>
                <p>
                  Jesteś zalogowany na koncie demo jako <b>{currentUser!.name}</b>. Demo „{DEMO_INFO[kind].title}” doda się do Twojego konta.
                </p>
                {error && <p className={d.error}>{error}</p>}
                <div className="flex flex-wrap items-center gap-3">
                  <button type="button" className={s.btn} onClick={() => addDemo()} disabled={busy}>
                    {busy && <Loader2 className="h-4 w-4 animate-spin" />}
                    Wejdź do dema: {DEMO_INFO[kind].title} <ArrowRight className="h-4 w-4" />
                  </button>
                  <Link href="/client" className={`${s.btn} ${s.btnLine}`}>
                    Wróć do programu
                  </Link>
                </div>
              </div>
            ) : (
              <form onSubmit={start} className="space-y-5">
                <div className={d.step}>
                  <b>02</b>
                  <h2 id="step-2">Zostaw kontakt i wejdź</h2>
                </div>
                <div className={d.chosen}>
                  <span>
                    Wybrane demo: <b>{DEMO_INFO[kind].title}</b>
                  </span>
                  <button type="button" onClick={() => document.getElementById('step-1')?.scrollIntoView({ behavior: 'smooth', block: 'start' })}>
                    Zmień
                  </button>
                </div>
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className={cn(d.field, 'space-y-1.5')}>
                    <label htmlFor="d-name">Imię i nazwisko</label>
                    <Input ref={nameRef} id="d-name" className={fieldCls} value={form.name} onChange={e => set('name', e.target.value)} autoComplete="name" required />
                  </div>
                  <div className={cn(d.field, 'space-y-1.5')}>
                    <label htmlFor="d-company">Nazwa Twojej firmy (opcjonalnie)</label>
                    <Input id="d-company" className={fieldCls} value={form.companyName} onChange={e => set('companyName', e.target.value)} autoComplete="organization" />
                  </div>
                  <div className={cn(d.field, 'space-y-1.5')}>
                    <label htmlFor="d-email">E-mail</label>
                    <Input id="d-email" className={fieldCls} type="email" value={form.email} onChange={e => set('email', e.target.value)} autoComplete="email" required />
                  </div>
                  <div className={cn(d.field, 'space-y-1.5')}>
                    <label htmlFor="d-phone">Telefon</label>
                    <Input
                      id="d-phone"
                      className={fieldCls}
                      type="tel"
                      value={form.phone}
                      onChange={e => set('phone', e.target.value)}
                      autoComplete="tel"
                      placeholder="600 100 200"
                      required
                    />
                  </div>
                  <div className={cn(d.field, 'space-y-1.5 sm:col-span-2')}>
                    <label htmlFor="d-pass">Hasło do konta demo (min. 8 znaków)</label>
                    <Input
                      id="d-pass"
                      className={fieldCls}
                      type="password"
                      value={form.password}
                      onChange={e => set('password', e.target.value)}
                      autoComplete="new-password"
                      minLength={8}
                      required
                    />
                    <p className={d.hint}>Tym e-mailem i hasłem wrócisz do demo przez zwykłe logowanie.</p>
                  </div>
                </div>
                <label className="flex items-start gap-2.5 text-sm">
                  <input type="checkbox" className="mt-1 h-4 w-4 accent-teal-600" checked={consent} onChange={e => setConsent(e.target.checked)} required />
                  <span>
                    Zgadzam się na kontakt telefoniczny i mailowy w sprawie programu MiSKA. Szczegóły w{' '}
                    <Link href="/polityka-prywatnosci" className="underline" style={{ color: 'var(--site-accent)' }} target="_blank">
                      polityce prywatności
                    </Link>
                    .
                  </span>
                </label>
                {error && (
                  <p className={d.error}>
                    {error}{' '}
                    {emailTaken && (
                      <Link href="/login?next=/demo" className="font-semibold underline">
                        Zaloguj się
                      </Link>
                    )}
                  </p>
                )}
                <div className="flex flex-wrap items-center gap-4">
                  <button type="submit" className={s.btn} disabled={busy}>
                    {busy && <Loader2 className="h-4 w-4 animate-spin" />}
                    {busy ? 'Przygotowujemy firmę demo…' : 'Wejdź do dema'}
                    {!busy && <ArrowRight className="h-4 w-4" />}
                  </button>
                  <span className={d.hint}>
                    Masz już konto?{' '}
                    <Link href="/login" className="font-semibold" style={{ color: 'var(--site-accent)' }}>
                      Zaloguj się
                    </Link>
                  </span>
                </div>
              </form>
            )}
          </div>
        )}

        <p className={d.footNote}>
          <ShieldCheck />
          Demo jest oddzielone od prawdziwych firm: e-maile, SMS-y, WhatsApp i KSeF są wyłączone. Firma demo jest kasowana po {DEMO_TTL_DAYS} dniach bez
          logowania, a w każdej chwili możesz zacząć od nowa.
        </p>
      </main>
    </div>
  )
}

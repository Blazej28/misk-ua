'use client'

import { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import Image from 'next/image'
import { useRouter } from 'next/navigation'
import { ArrowLeft, ArrowRight, Loader2, ShieldCheck } from 'lucide-react'
import { Input } from '@/components/ui/input'
import { useAuth } from '@/lib/auth'
import { DEMO_INFO, DEMO_TTL_DAYS, type DemoKind } from '@/lib/demo/kinds'
import { DemoKindPicker, enterDemoCompany } from '@/components/demo/demo-kind-picker'
import { VisitorChatWidget } from '@/components/visitor-chat/visitor-chat-widget'
import { cn } from '@/lib/utils'
import s from '@/components/public-site/site.module.css'
import { siteFonts } from '@/components/public-site/fonts'
import d from '@/components/demo/demo.module.css'

export default function DemoPage() {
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
  const title = kind ? DEMO_INFO[kind].title : null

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
    if (!kind) return setError('Najpierw wybierz branżę.')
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
      enterDemoCompany(j.user.id, j.companyId, j.accountant === true)
    } catch {
      setError('Brak połączenia. Spróbuj ponownie.')
      setBusy(false)
    }
  }

  const addDemo = async () => {
    if (!kind || !currentUser) return setError('Najpierw wybierz branżę.')
    setBusy(true)
    setError(null)
    const r = await fetch('/api/demo/add', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ kind }) })
    const j = await r.json().catch(() => ({}))
    if (!r.ok || !j.companyId) {
      setError(j.error ?? 'Nie udało się przygotować demo')
      setBusy(false)
      return
    }
    enterDemoCompany(currentUser.id, j.companyId, j.accountant === true)
  }

  return (
    <div className={cn(s.page, siteFonts, d.light)}>
      <header className={s.header}>
        <div className={s.wrap}>
          <div className={d.headLeft}>
            <button type="button" onClick={back} className={d.back} aria-label="Wstecz">
              <ArrowLeft /> <span>Wstecz</span>
            </button>
            <Link href="/welcome" className={s.brand} aria-label="MiSKA, strona główna">
              <span className={d.avatar}>
                <Image src="/images/miska-avatar.webp" alt="" fill sizes="42px" style={{ objectFit: 'cover' }} priority />
              </span>
              <span className={s.brandText}>
                <small>Moja Interaktywna</small>
                <b>Super Księgowa</b>
              </span>
            </Link>
          </div>
          <nav className={s.nav} aria-label="Nawigacja">
            <Link href="/welcome" className={s.navHide}>
              Strona główna
            </Link>
            <Link href="/login" className={`${s.btn} ${s.btnSm} ${s.btnLine} ${d.nowrap}`}>
              Zaloguj się
            </Link>
          </nav>
        </div>
      </header>

      <main className={s.wrap}>
        <section className={d.hero} aria-labelledby="demo-heading">
          <h1 id="demo-heading">
            Zobacz MiSKA <em>w firmie</em> takiej jak Twoja.
          </h1>
          <p className={d.lead}>
            Wybierz branżę, zostaw kontakt i w kilka sekund wchodzisz jako właściciel firmy demo: faktury, bank, magazyn, oferty, pracownicy, auta i polisy. Prowadzisz biuro rachunkowe? Wybierz „Biuro rachunkowe” i wejdź jako księgowa z kilkoma klientami.
          </p>
        </section>

        <div className={d.layout}>
          <section aria-labelledby="step-1">
            <div className={d.colTitle}>
              <b>01</b>
              <h2 id="step-1">Wybierz branżę</h2>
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
              <h2 id="step-2">{loggedDemo ? 'Otwórz demo' : 'Zostaw kontakt i wejdź'}</h2>
            </div>
            {loggedDemo ? (
              <div className={d.stack}>
                <div className={cn(d.chosen, !kind && d.chosenEmpty)}>{title ? <span>Wybrane demo: <b>{title}</b></span> : <span>Najpierw wybierz branżę</span>}</div>
                <p className={d.hint}>
                  Jesteś zalogowany na koncie demo jako <b>{currentUser!.name}</b>. Wybrane demo doda się do Twojego konta.
                </p>
                {error && <p className={d.error}>{error}</p>}
                <button type="button" className={d.submit} onClick={addDemo} disabled={busy || !kind}>
                  {busy ? <Loader2 className="animate-spin" /> : null}
                  {title ? `Wejdź do dema: ${title}` : 'Wejdź do dema'} {!busy && <ArrowRight />}
                </button>
                <Link href="/client" className={d.secondary}>
                  Wróć do programu
                </Link>
              </div>
            ) : (
              <form onSubmit={start}>
                <div className={cn(d.chosen, !kind && d.chosenEmpty)}>{title ? <span>Wybrane demo: <b>{title}</b></span> : <span>Najpierw wybierz branżę</span>}</div>
                <div className={d.field}>
                  <label htmlFor="d-name">Imię i nazwisko</label>
                  <Input id="d-name" className={d.input} value={form.name} onChange={e => set('name', e.target.value)} autoComplete="name" required />
                </div>
                <div className={d.row2}>
                  <div className={d.field}>
                    <label htmlFor="d-email">E-mail</label>
                    <Input id="d-email" className={d.input} type="email" value={form.email} onChange={e => set('email', e.target.value)} autoComplete="email" required />
                  </div>
                  <div className={d.field}>
                    <label htmlFor="d-phone">Telefon</label>
                    <Input id="d-phone" className={d.input} type="tel" value={form.phone} onChange={e => set('phone', e.target.value)} autoComplete="tel" placeholder="600 100 200" required />
                  </div>
                </div>
                <div className={d.row2}>
                  <div className={d.field}>
                    <label htmlFor="d-company">Firma (opcjonalnie)</label>
                    <Input id="d-company" className={d.input} value={form.companyName} onChange={e => set('companyName', e.target.value)} autoComplete="organization" />
                  </div>
                  <div className={d.field}>
                    <label htmlFor="d-pass">Hasło (min. 8)</label>
                    <Input id="d-pass" className={d.input} type="password" value={form.password} onChange={e => set('password', e.target.value)} autoComplete="new-password" minLength={8} required />
                  </div>
                </div>
                <p className={d.hint}>Tym e-mailem i hasłem wrócisz do demo przez zwykłe logowanie.</p>
                <label className={d.consent}>
                  <input type="checkbox" checked={consent} onChange={e => setConsent(e.target.checked)} required />
                  <span>
                    Zgadzam się na kontakt telefoniczny i mailowy w sprawie programu MiSKA (
                    <Link href="/polityka-prywatnosci" className="underline" style={{ color: 'var(--site-accent)' }} target="_blank">
                      polityka prywatności
                    </Link>
                    ).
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
                <button type="submit" className={d.submit} disabled={busy}>
                  {busy ? <Loader2 className="animate-spin" /> : null}
                  {busy ? 'Przygotowujemy firmę demo…' : title ? `Wejdź do dema: ${title}` : 'Wejdź do dema'}
                  {!busy && <ArrowRight />}
                </button>
              </form>
            )}
            <p className={d.safe}>
              <ShieldCheck />
              <span>
                Nic nie jest wysyłane naprawdę (e-mail, SMS, WhatsApp, KSeF wyłączone). Firma demo znika po {DEMO_TTL_DAYS} dniach bez logowania.
              </span>
            </p>
          </section>
        </div>
      </main>

      <VisitorChatWidget />
    </div>
  )
}

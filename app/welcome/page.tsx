import type { Metadata } from 'next'
import Image from 'next/image'
import Link from 'next/link'
import { VisitorChatWidget } from '@/components/visitor-chat/visitor-chat-widget'
import { PricingTabs } from '@/components/pricing/pricing-tabs'
import { PRICES_VISIBLE } from '@/lib/pricing/visibility'
import { PhoneActions } from '@/components/public-site/phone-actions'
import { COMPANY } from '@/lib/company/info'
import s from '@/components/public-site/site.module.css'
import { siteFonts } from '@/components/public-site/fonts'

export const metadata: Metadata = {
  title: 'MiSKA – Moja Interaktywna Super Księgowa AI | program księgowy online',
  description:
    'Program księgowy online z asystentką AI: faktury i KSeF, dokumenty, księgowość, kadry i płace, kontakt z księgową przez WhatsApp. Tworzy V TASK sp. z o.o.',
}

const FEATURES = [
  { label: 'KSeF', title: 'Faktury i KSeF', text: 'Wystawianie faktur do KSeF, korekty, proformy, faktury cykliczne i dwujęzyczne. Błędny NIP nabywcy naprawiony jednym przyciskiem, noty obciążeniowe i uznaniowe (kary, odsetki, rekompensaty). Biuro codziennie pobiera faktury sprzedaży i zakupu z KSeF.', stack: 'KSeF 2.0 · JPK_V7 · e-faktury' },
  { label: 'Dokumenty', title: 'Dokumenty i bank', text: 'Zdjęcia paragonów, odczyt faktur, umów i wyciągów przez AI, dopasowanie płatności do faktur, rejestry VAT. Protokoły przekazania dokumentów między klientem a biurem.', stack: 'OCR · AI · wyciągi PDF' },
  { label: 'Księgi', title: 'Księgowość', text: 'KPiR, ryczałt i pełna księgowość: zaliczki PIT, ZUS, środki trwałe, zeznania roczne, CIT i zamknięcie roku.', stack: 'KPiR · ryczałt · pełna księgowość' },
  { label: 'Kadry', title: 'Kadry i płace', text: 'Pracownicy, umowy, listy obecności, listy płac ze składkami ZUS i zaliczkami PIT, PIT-11, dokumenty kadrowe, badania i uprawnienia z przypomnieniem o ważności. Delegacje z dietami i kilometrówką, zaświadczenia o zarobkach, staż pracy wg zasad 2026, autozapis do PPK 2027 z gotowymi pismami oraz jawność płac: wartościowanie stanowisk i luka płacowa. Kartoteki przechowujemy tak długo, jak wymagają przepisy (co najmniej 10 lat).', stack: 'listy płac · delegacje · jawność płac' },
  { label: 'Sprzedaż', title: 'Oferty, cennik, projekty', text: 'Oferta z zapytania klienta przygotowana przez AI, cennik, magazyn, projekty i ich opłacalność.', stack: 'oferty · magazyn · projekty' },
  { label: 'Kontakt', title: 'WhatsApp z AI', text: 'Zdjęcie paragonu czy pytanie o podatki wysłane na WhatsApp trafia od razu do programu. MiSKA odpowiada, księgowa widzi wszystko.', stack: 'WhatsApp · asystentka MiSKA' },
]

export default function Home() {
  return (
    <div className={`${s.page} ${siteFonts}`}>
      <header className={s.header}>
        <div className={s.wrap}>
          <Link href="/welcome" className={s.brand} aria-label="MiSKA, strona główna">
            <span className={s.brandImg}>
              <Image src="/images/logo.webp" alt="" fill sizes="40px" style={{ objectFit: 'cover' }} />
            </span>
            <span className={s.brandText}>
              <small>Moja Interaktywna</small>
              <b>Super Księgowa</b>
            </span>
          </Link>
          <nav className={s.nav} aria-label="Nawigacja">
            <a href="#funkcje" className={s.navHide}>Funkcje</a>
            <a href="#cennik" className={s.navHide}>{PRICES_VISIBLE ? 'Cennik' : 'Ceny'}</a>
            <Link href="/o-nas" className={s.navHide}>O nas</Link>
            <Link href="/demo" className={s.navHide}>Demo</Link>
            <Link href="/login" className={s.navHide}>Zaloguj się</Link>
            <Link href="/register" className={`${s.btn} ${s.btnSm}`}>Zarejestruj firmę</Link>
          </nav>
        </div>
      </header>

      <main>
        <section className={s.hero} aria-labelledby="hero-heading">
          <div className={`${s.wrap} ${s.heroGrid}`}>
            <div>
              <p className={s.label}>Program księgowy online · asystentka AI · KSeF</p>
              <h1 id="hero-heading">
                Księgowość, która <em>pracuje</em> razem z Tobą.
              </h1>
              <p className={s.lead}>
                MiSKA łączy firmę z jej księgową lub biurem rachunkowym. Faktury z KSeF, dokumenty i rozliczenia w jednym miejscu,
                kontakt przez WhatsApp. AI podpowiada, księgowa zatwierdza.
              </p>
              <div className={s.actions}>
                <Link href="/register" className={s.btn}>Zarejestruj firmę →</Link>
                <Link href="/demo" className={`${s.btn} ${s.btnLine}`}>Wypróbuj demo</Link>
                <Link href="/login" className={`${s.btn} ${s.btnLine}`}>Zaloguj się</Link>
              </div>
            </div>

            <aside className={s.card} aria-label="Twój miesiąc w MiSKA">
              <div className={s.cardHead}>
                <span className={s.mono}><span className={s.dot} aria-hidden="true" />Twój miesiąc w MiSKA</span>
                <span className={`${s.mono} ${s.muted}`}>firma + księgowa</span>
              </div>
              <ul className={s.checks}>
                <li><span><strong>Faktury z KSeF</strong> pobierane codziennie, bez wysyłania plików</span></li>
                <li><span><strong>Paragon na WhatsApp</strong> trafia do programu, AI go odczytuje</span></li>
                <li><span><strong>Brakujące dokumenty</strong> widać od razu w danym miesiącu</span></li>
                <li><span><strong>Podatki i ZUS</strong>: kwoty i terminy od księgowej w kalendarzu</span></li>
                <li><span><strong>Zamknięcie miesiąca</strong> zatwierdza księgowa, nie AI</span></li>
              </ul>
              <div className={`${s.cardFoot} ${s.mono}`}>działa w przeglądarce na komputerze i telefonie</div>
            </aside>
          </div>
        </section>

        <section className={s.strip} aria-label="Najważniejsze informacje">
          <div className={`${s.wrap} ${s.stripGrid}`}>
            <div className={s.fact}><strong>KSeF 2.0</strong><span>wystawianie i codzienne pobieranie faktur</span></div>
            <div className={s.fact}><strong>WhatsApp</strong><span>dokumenty i pytania prosto z telefonu</span></div>
            <div className={s.fact}><strong>AI + księgowa</strong><span>AI nie księguje samo, zatwierdza człowiek</span></div>
            <div className={s.fact}><strong>PL · EN · DE · RU</strong><span>program w czterech językach</span></div>
          </div>
        </section>

        <section className={s.section} id="funkcje" aria-labelledby="features-heading">
          <div className={s.wrap}>
            <div className={s.head}>
              <h2 id="features-heading">Co obejmuje program</h2>
              <p>Od faktury po zeznanie roczne. Firma dodaje dokumenty, księgowa ma wszystko w jednym panelu, a MiSKA pilnuje, czego brakuje.</p>
            </div>

            <article className={s.pipeline} aria-labelledby="ai-heading">
              <div>
                <p className={s.label}>AI w księgowości</p>
                <h3 id="ai-heading">Dokument wchodzi, dane są w księgach. Człowiek zatwierdza.</h3>
                <p>Faktury, paragony, wyciągi i umowy odczytuje AI, a księgowa sprawdza wynik. Asystentka MiSKA odpowiada na pytania o dane Twojej firmy: sprzedaż, koszty, podatki i terminy.</p>
                <ul className={s.uses} aria-label="Przykłady">
                  <li>odczyt faktur i paragonów</li>
                  <li>wyciągi bankowe z PDF</li>
                  <li>oferta z e-maila klienta</li>
                  <li>pytania o podatki</li>
                </ul>
              </div>
              <ol className={s.flow} aria-label="Jak MiSKA obsługuje dokument">
                <li><div><strong>Dokument</strong><span>KSeF, zdjęcie z WhatsApp, PDF, skan</span></div><em>input</em></li>
                <li><div><strong>Odczyt</strong><span>numer, kontrahent, kwoty, VAT, kategoria</span></div><em>OCR</em></li>
                <li className={s.core}><div><strong>MiSKA AI</strong><span>dopasowuje płatność, kategorię i okres</span></div><em>AI</em></li>
                <li><div><strong>Księgowa</strong><span>sprawdza i zatwierdza</span></div><em>check</em></li>
                <li><div><strong>Księgi i deklaracje</strong><span>KPiR, ryczałt, VAT, JPK, PIT, CIT</span></div><em>output</em></li>
              </ol>
            </article>

            <div className={s.services}>
              {FEATURES.map(f => (
                <article key={f.title} className={s.svc}>
                  <p className={s.label}>{f.label}</p>
                  <h3>{f.title}</h3>
                  <p>{f.text}</p>
                  <p className={s.stack}>{f.stack}</p>
                </article>
              ))}
            </div>
          </div>
        </section>

        <section className={`${s.section} ${s.band}`} id="dla-kogo" aria-labelledby="who-heading">
          <div className={s.wrap}>
            <div className={s.head}>
              <div>
                <p className={s.label} style={{ marginBottom: 14 }}>Dla kogo</p>
                <h2 id="who-heading">Jeden program dla firmy, księgowej i Ciebie</h2>
              </div>
              <p>Firma i jej księgowa pracują na tych samych danych. Osoba prywatna rozlicza własny PIT z pomocą MiSKI.</p>
            </div>
            <div className={s.who}>
              <article className={s.whoCard}>
                <p className={s.label}>Firmy</p>
                <h3>JDG i spółki</h3>
                <ul>
                  <li>faktury do KSeF i oferty</li>
                  <li>dokumenty kosztowe ze zdjęcia</li>
                  <li>podatki, ZUS i terminy w kalendarzu</li>
                </ul>
                <Link href="/register" className={`${s.btn} ${s.btnLine} ${s.btnSm}`}>Zarejestruj firmę</Link>
              </article>
              <article className={s.whoCard}>
                <p className={s.label}>Biura rachunkowe</p>
                <h3>Księgowe i biura</h3>
                <ul>
                  <li>wszyscy klienci w jednym panelu</li>
                  <li>KSeF klientów pobierany codziennie</li>
                  <li>rozliczenie i zamknięcie miesiąca</li>
                </ul>
                <a href="#cennik-biura" className={`${s.btn} ${s.btnLine} ${s.btnSm}`}>Zobacz warunki</a>
              </article>
              <article className={s.whoCard}>
                <p className={s.label}>Prywatnie</p>
                <h3>Własny PIT</h3>
                <ul>
                  <li>PIT-37, PIT-36, PIT-38, PIT-28</li>
                  <li>odczyt PIT-11 przez AI</li>
                  <li>ulgi i rozliczenie z małżonkiem</li>
                </ul>
                <a href="#cennik-prywatnie" className={`${s.btn} ${s.btnLine} ${s.btnSm}`}>{PRICES_VISIBLE ? 'Pakiety od 0 zł' : 'Zapytaj o cenę'}</a>
              </article>
            </div>
          </div>
        </section>

        <section className={`${s.section} ${s.pricing}`} id="cennik" aria-labelledby="pricing-heading">
          <div className={s.wrap}>
            <div className={s.head}>
              <h2 id="pricing-heading">{PRICES_VISIBLE ? 'Cennik' : 'Ceny'}</h2>
              <p>{PRICES_VISIBLE ? 'Ceny netto dla firm i biur, brutto dla osób prywatnych.' : 'Cenę ustalamy indywidualnie dla każdej firmy, biura i osoby prywatnej.'}</p>
            </div>
            <PricingTabs />
          </div>
        </section>

        <section className={`${s.section} ${s.band} ${s.contact}`} id="kontakt" aria-labelledby="contact-heading">
          <div className={`${s.wrap} ${s.contactGrid}`}>
            <div>
              <h2 id="contact-heading">Zacznij <em>dziś</em>.</h2>
              <p>Zarejestruj firmę w kilka minut: podajesz NIP, a dane uzupełniają się z rejestrów. Masz pytania o wdrożenie? Zadzwoń albo napisz do MiSKI w czacie.</p>
            </div>
            <div className={s.reach}>
              <div className={s.reachRow}>
                <a href={COMPANY.phoneHref} className={s.reachNumber}>{COMPANY.phone}</a>
                <small>pytania i wdrożenia</small>
                <PhoneActions className={s.reachActions} />
              </div>
              <Link className={s.reachRow} href="/register">
                <span>Zarejestruj firmę</span>
                <small>bezpłatny start</small>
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
                <span className={s.brandText}><small>Moja Interaktywna</small><b>Super Księgowa</b></span>
              </Link>
              <p className={s.tagline}>MiSKA: faktury, księgowość, kadry, finanse i automatyzacja z asystentką AI.</p>
            </div>
            <div>
              <p className={s.label}>Twórca programu</p>
              <p className={s.legal}>
                {COMPANY.name}
                {COMPANY.address && <><br />{COMPANY.address}</>}
                {COMPANY.nip && <><br />NIP {COMPANY.nip}</>}
                {COMPANY.krs && <><br />KRS {COMPANY.krs}</>}
              </p>
            </div>
            <div>
              <p className={s.label}>Na skróty</p>
              <ul>
                <li><Link href="/o-nas">O nas</Link></li>
                <li><a href="https://fikumiku.studio" target="_blank" rel="noopener">Fikumiku – kolorowanki dla dzieci</a></li>
                <li><a href="#cennik">{PRICES_VISIBLE ? 'Cennik' : 'Ceny'}</a></li>
                <li><Link href="/login">Zaloguj się</Link></li>
                <li><Link href="/register">Zarejestruj firmę</Link></li>
                <li><Link href="/regulamin">Regulamin</Link></li>
                <li><Link href="/polityka-prywatnosci">Polityka prywatności</Link></li>
              </ul>
            </div>
          </div>
          <div className={s.bottom}>
            <span className={`${s.mono} ${s.muted}`}>© 2026 {COMPANY.name}</span>
            <span className={`${s.mono} ${s.muted}`}>
              <a href={COMPANY.phoneHref}>{COMPANY.phone}</a>{' · '}
              <a href={COMPANY.whatsappHref} target="_blank" rel="noopener noreferrer">WhatsApp</a>
            </span>
          </div>
        </div>
      </footer>
      <VisitorChatWidget />
    </div>
  )
}
